import { env, has } from "@/lib/env";
import {
  normalizeWhatsAppNumber,
  toGraphApiNumber,
  type WhatsAppSendResult,
} from "./types";

/**
 * Client for a self-hosted OpenWA gateway (github.com/rmyndharis/OpenWA) —
 * the third WhatsApp option, for a real WhatsApp account you own instead of a
 * third-party API. It's a separate deployed service (own Railway app,
 * Chromium, a persistent volume for the session); this file just talks to
 * its REST API over plain `fetch`, same shape as the Meta client, no SDK.
 *
 * BAN RISK IS REAL. This drives a real WhatsApp Web session — WhatsApp's
 * anti-abuse systems can restrict or ban the number. Use a dedicated number,
 * never a primary personal account, and keep OPENWA sending pacing enabled
 * on the gateway (see backend/.env.example).
 *
 * Degrades to a logged no-op (ok:true, mode:'logged') when OpenWA isn't
 * configured, matching the Meta/Twilio clients so callers can treat "not
 * configured" as a soft outcome rather than a failure.
 */

/** OpenWA's code for "the send was refused by its own pacing/warm-up limiter". */
const SEND_PACING_LIMITED = "SEND_PACING_LIMITED";

const MAX_BODY_CHARS = 4096;

type OpenWaError = { statusCode?: number; code?: string; message?: string };
type OpenWaSuccess = { messageId?: string; timestamp?: string | number };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postSendText(
  chatId: string,
  body: string,
): Promise<Response> {
  const url = `${env.OPENWA_BASE_URL.replace(/\/+$/, "")}/api/sessions/${encodeURIComponent(env.OPENWA_SESSION_ID)}/messages/send-text`;

  return fetch(url, {
    method: "POST",
    headers: {
      "X-API-Key": env.OPENWA_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ chatId, text: body, linkPreview: false }),
    // The gateway is a self-hosted process (Chromium mid-reconnect can hang a
    // request); Meta/Twilio talk to hyperscaler endpoints and don't need this.
    signal: AbortSignal.timeout(env.OPENWA_TIMEOUT_MS),
  });
}

export async function sendWhatsAppViaOpenWA(opts: {
  to: string;
  body: string;
}): Promise<WhatsAppSendResult> {
  const to = normalizeWhatsAppNumber(opts.to);
  if (!to) {
    return { ok: false, mode: "sent", error: `Invalid WhatsApp number: ${opts.to}` };
  }

  if (opts.body.length > MAX_BODY_CHARS) {
    return {
      ok: false,
      mode: "sent",
      error: `Message is ${opts.body.length} characters; OpenWA's limit is ${MAX_BODY_CHARS}`,
    };
  }

  if (!has.openwa()) {
    console.info("[whatsapp:openwa] Not configured — logging instead of sending", {
      to,
      bodyPreview: opts.body.slice(0, 120),
    });
    return { ok: true, mode: "logged" };
  }

  const chatId = `${toGraphApiNumber(to)}@c.us`;

  try {
    let response = await postSendText(chatId, opts.body);

    // 409 also fires for a few seconds while WhatsApp Web's own page does a
    // periodic reload and the engine re-injects — retryable, not a real
    // failure. One retry covers that window without turning every genuine
    // "session not ready" into a slow request.
    if (response.status === 409) {
      await sleep(2000);
      response = await postSendText(chatId, opts.body);
    }

    const payload = (await response.json().catch(() => ({}))) as OpenWaSuccess &
      OpenWaError;

    if (!response.ok) {
      if (payload.code === SEND_PACING_LIMITED) {
        return {
          ok: false,
          mode: "sent",
          error: `OpenWA refused the send: its own pacing/warm-up limiter is active — ${payload.message ?? "rate limited"}. This is the gateway's ban-prevention working, not a bug.`,
        };
      }

      if (response.status === 409) {
        return {
          ok: false,
          mode: "sent",
          error: `OpenWA session '${env.OPENWA_SESSION_ID}' is not ready (still reconnecting or was never scanned): ${payload.message ?? "session not ready"}`,
        };
      }

      // Surfaced verbatim rather than swallowed — matches the Meta client's
      // stance: OpenWA's errors name the exact misconfiguration.
      return {
        ok: false,
        mode: "sent",
        error: `OpenWA gateway returned ${response.status}${payload.code ? ` (${payload.code})` : ""}: ${payload.message ?? "unknown error"}`,
      };
    }

    // 201, not 200, on success — response.ok covers both.
    return { ok: true, mode: "sent", sid: payload.messageId };
  } catch (error) {
    console.error("[whatsapp:openwa] Send failed:", error);
    return {
      ok: false,
      mode: "sent",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** WhatsApp "user" JID domains — an actual person's number, not a group/channel/broadcast. */
const USER_JID_DOMAINS = new Set(["c.us", "s.whatsapp.net"]);

/**
 * Inbound webhook payload → the same `{ from, text }` shape the Meta/Twilio
 * parsers produce. `from` is bare digits (no `whatsapp:` prefix, no `+`) —
 * findLeadIdByWhatsAppNumber runs it through normalizeWhatsAppNumber itself.
 *
 * This does NOT delegate to normalizeWhatsAppNumber for extraction, on
 * purpose: OpenWA's `data.from` is a WhatsApp JID
 * (`628123456789@c.us`), not a phone number, and blindly digit-stripping a
 * JID is unsafe for two shapes:
 *
 *   - Group/broadcast JIDs (`@g.us`, `@broadcast`) — excluded via `isGroup`/
 *     `kind`, not left to the digit-count check rejecting them by luck.
 *   - `@lid` (WhatsApp's privacy id, not a phone number) — stripping digits
 *     from one fabricates a plausible-looking but WRONG E.164 number, which
 *     could silently route a stranger's message (including a "STOP") into
 *     the wrong lead's timeline. Rejected unless the gateway resolved it to
 *     `senderPhone` (requires RESOLVE_LID_TO_PHONE=true — see .env.example).
 *
 * Also strips a `:<device>` suffix (multi-device JIDs) before extracting the
 * number, which a naive digit-strip would fold into the number itself.
 */
export function parseOpenWAInbound(
  payload: unknown,
): { from: string; text: string } | null {
  if (!payload || typeof payload !== "object") return null;

  const p = payload as { event?: unknown; data?: unknown };
  // OpenWA also posts message.sent / message.ack / session.* to the same
  // URL — the OpenWA analogue of Meta's status-only callbacks. Ignore them.
  if (p.event !== "message.received") return null;

  const d = p.data as Record<string, unknown> | undefined;
  if (!d || typeof d.from !== "string") return null;

  // `from` is the CHAT jid for a group/channel, not a person.
  if (d.isGroup === true) return null;
  if (typeof d.kind === "string" && d.kind !== "individual") return null;

  const body = typeof d.body === "string" ? d.body.trim() : "";
  if (!body) return null; // media-only, masked, or revoked message

  const at = d.from.lastIndexOf("@");
  if (at < 0) return null;
  const domain = d.from.slice(at + 1).toLowerCase();
  const user = d.from.slice(0, at).split(":")[0]; // strip :<device> suffix

  if (domain === "lid") {
    return typeof d.senderPhone === "string" && d.senderPhone
      ? { from: d.senderPhone, text: body }
      : null;
  }

  if (!USER_JID_DOMAINS.has(domain)) return null;
  return /^\d{8,15}$/.test(user) ? { from: user, text: body } : null;
}
