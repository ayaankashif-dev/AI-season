import { env, has } from "@/lib/env";
import {
  normalizeWhatsAppNumber,
  toGraphApiNumber,
  type WhatsAppSendResult,
} from "./types";

/**
 * Meta WhatsApp Cloud API client (graph.facebook.com), the first-party
 * alternative to the Twilio sandbox.
 *
 * THE CONSTRAINT THAT BITES: Meta only allows free-form text inside a
 * 24-hour "customer service window" that opens when the recipient messages
 * you. Outside it, the API rejects the send with error code 131047 and only
 * a pre-approved template will go through. For the admin-alert path this
 * means messaging the test number once from your phone before you expect
 * alerts; callers treat a rejection as a soft failure and fall back to email
 * (see services/notify/admin.ts), so a closed window degrades the channel
 * rather than losing the notification.
 *
 * Degrades to a logged no-op (ok:true, mode:'logged') when Meta isn't
 * configured, matching the Twilio client so callers can treat "not
 * configured" as a soft outcome rather than a failure.
 */

const GRAPH_VERSION = "v21.0";

/** Meta's code for "outside the 24h window, use a template instead". */
const OUTSIDE_WINDOW_CODE = 131047;

type GraphError = {
  error?: { message?: string; code?: number; error_subcode?: number };
};

type GraphSuccess = { messages?: Array<{ id?: string }> };

export async function sendWhatsAppViaMeta(opts: {
  to: string;
  body: string;
}): Promise<WhatsAppSendResult> {
  const to = normalizeWhatsAppNumber(opts.to);
  if (!to) {
    return { ok: false, mode: "sent", error: `Invalid WhatsApp number: ${opts.to}` };
  }

  if (!has.metaWhatsApp()) {
    console.info("[whatsapp:meta] Not configured — logging instead of sending", {
      to,
      bodyPreview: opts.body.slice(0, 120),
    });
    return { ok: true, mode: "logged" };
  }

  try {
    const url = `https://graph.facebook.com/${GRAPH_VERSION}/${env.META_WHATSAPP_PHONE_NUMBER_ID}/messages`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.META_WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: toGraphApiNumber(to),
        type: "text",
        // Link previews off: the meeting link would otherwise render a card
        // that pushes the actual message out of the notification preview.
        text: { preview_url: false, body: opts.body },
      }),
    });

    const payload = (await response.json().catch(() => ({}))) as GraphSuccess & GraphError;

    if (!response.ok) {
      const code = payload.error?.code;
      const detail = payload.error?.message ?? `HTTP ${response.status}`;

      if (code === OUTSIDE_WINDOW_CODE) {
        return {
          ok: false,
          mode: "sent",
          error:
            `Meta rejected the send: the 24-hour messaging window for ${to} is closed. ` +
            `Send any WhatsApp message to your Cloud API number to reopen it, or use an ` +
            `approved template. (code ${code}: ${detail})`,
        };
      }

      // Surfaced verbatim rather than swallowed: Meta's errors name the exact
      // misconfiguration (unregistered recipient, expired token, wrong phone
      // number id), and guessing at them from a generic message wastes time.
      return {
        ok: false,
        mode: "sent",
        error: `Meta Graph API returned ${response.status}${code ? ` (code ${code})` : ""}: ${detail}`,
      };
    }

    return { ok: true, mode: "sent", sid: payload.messages?.[0]?.id };
  } catch (error) {
    console.error("[whatsapp:meta] Send failed:", error);
    return {
      ok: false,
      mode: "sent",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Inbound webhook payload → the same `{ from, text }` shape the Twilio branch
 * produces. Meta nests messages several levels deep and also delivers
 * status-only callbacks (sent/delivered/read) on the same endpoint, which
 * carry no `messages` array — those return null and are ignored by the caller.
 */
export function parseMetaInbound(
  payload: unknown,
): { from: string; text: string } | null {
  if (!payload || typeof payload !== "object") return null;

  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return null;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown }).changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> }).value;
      const messages = value?.messages;
      if (!Array.isArray(messages)) continue;

      for (const message of messages) {
        const m = message as {
          from?: unknown;
          type?: unknown;
          text?: { body?: unknown };
          button?: { text?: unknown };
        };
        if (typeof m.from !== "string") continue;

        // Interactive/button replies carry their label somewhere else; plain
        // text covers the reply and STOP paths this pipeline acts on.
        const body =
          typeof m.text?.body === "string"
            ? m.text.body
            : typeof m.button?.text === "string"
              ? m.button.text
              : null;

        if (body && body.trim().length > 0) {
          return { from: m.from, text: body.trim() };
        }
      }
    }
  }

  return null;
}
