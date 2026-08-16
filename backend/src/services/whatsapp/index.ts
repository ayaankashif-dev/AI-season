import { env, has } from "@/lib/env";
import { parseMetaInbound, sendWhatsAppViaMeta } from "./meta";
import { parseOpenWAInbound, sendWhatsAppViaOpenWA } from "./openwa";
import { parseTwilioInbound, sendWhatsAppViaTwilio } from "./twilio";
import { normalizeWhatsAppNumber, type WhatsAppProvider, type WhatsAppSendResult } from "./types";

export { normalizeWhatsAppNumber };
export type { WhatsAppProvider, WhatsAppSendResult };

/**
 * Single entry point for WhatsApp, so callers never name a vendor.
 *
 * Meta's Cloud API is the default when multiple are configured: it's
 * first-party, has no sandbox-join step, and doesn't expire. Twilio and
 * OpenWA stay supported as alternatives — Twilio because the sandbox is a
 * faster path if you already have an account, OpenWA because it sends from a
 * real WhatsApp account you own instead of a third-party API (own ban risk;
 * see services/whatsapp/openwa.ts).
 *
 * WHATSAPP_PROVIDER pins the choice explicitly; otherwise whichever provider
 * has credentials wins, and "none" means every send degrades to a logged
 * no-op instead of an error.
 */
export function activeWhatsAppProvider(): WhatsAppProvider {
  const pinned = env.WHATSAPP_PROVIDER.toLowerCase();
  if (pinned === "meta" || pinned === "twilio" || pinned === "openwa") return pinned;

  if (has.metaWhatsApp()) return "meta";
  if (has.twilio()) return "twilio";
  if (has.openwa()) return "openwa";
  return "none";
}

export function sendWhatsApp(opts: {
  to: string;
  body: string;
}): Promise<WhatsAppSendResult> {
  const provider = activeWhatsAppProvider();
  switch (provider) {
    case "twilio":
      return sendWhatsAppViaTwilio(opts);
    case "openwa":
      return sendWhatsAppViaOpenWA(opts);
    case "meta":
      return sendWhatsAppViaMeta(opts);
    case "none":
      // No provider configured: Meta's client already returns a logged
      // no-op in this case, so route here explicitly rather than via a
      // `default:` — that way TypeScript fails the build if a future fourth
      // provider is added to the union but not to this switch, instead of
      // silently sending it through Meta.
      return sendWhatsAppViaMeta(opts);
  }
}

/**
 * Sends to the admin's own number. Kept separate from sendWhatsApp because
 * notify/admin.ts treats "no admin number configured" as a distinct soft case
 * from "no provider credentials", and falls back to email either way.
 */
export function sendAdminWhatsApp(body: string): Promise<WhatsAppSendResult> {
  if (!env.ADMIN_WHATSAPP_NUMBER) {
    console.info("[whatsapp] No ADMIN_WHATSAPP_NUMBER — logging instead of sending", {
      bodyPreview: body.slice(0, 120),
    });
    return Promise.resolve({ ok: true, mode: "logged" });
  }

  return sendWhatsApp({ to: env.ADMIN_WHATSAPP_NUMBER, body });
}

/**
 * Normalizes any provider's inbound webhook body into `{ from, text }`. All
 * three shapes are tried regardless of the configured provider so a stray
 * delivery during a provider switch still routes correctly. OpenWA is tried
 * first — it's the cheapest discriminator (keys on a top-level `event`
 * string) and payloads from the other two providers never match it.
 */
export function parseInboundWhatsApp(
  payload: unknown,
): { from: string; text: string } | null {
  return (
    parseOpenWAInbound(payload) ?? parseMetaInbound(payload) ?? parseTwilioInbound(payload)
  );
}
