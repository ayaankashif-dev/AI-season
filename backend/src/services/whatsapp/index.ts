import { env, has } from "@/lib/env";
import { parseMetaInbound, sendWhatsAppViaMeta } from "./meta";
import { parseTwilioInbound, sendWhatsAppViaTwilio } from "./twilio";
import { normalizeWhatsAppNumber, type WhatsAppProvider, type WhatsAppSendResult } from "./types";

export { normalizeWhatsAppNumber };
export type { WhatsAppProvider, WhatsAppSendResult };

/**
 * Single entry point for WhatsApp, so callers never name a vendor.
 *
 * Meta's Cloud API is the default when both are configured: it's first-party,
 * has no sandbox-join step, and doesn't expire. Twilio stays supported because
 * the sandbox is still the faster path if you already have an account.
 *
 * WHATSAPP_PROVIDER pins the choice explicitly; otherwise whichever provider
 * has credentials wins, and "none" means every send degrades to a logged
 * no-op instead of an error.
 */
export function activeWhatsAppProvider(): WhatsAppProvider {
  const pinned = env.WHATSAPP_PROVIDER.toLowerCase();
  if (pinned === "meta" || pinned === "twilio") return pinned;

  if (has.metaWhatsApp()) return "meta";
  if (has.twilio()) return "twilio";
  return "none";
}

export function sendWhatsApp(opts: {
  to: string;
  body: string;
}): Promise<WhatsAppSendResult> {
  return activeWhatsAppProvider() === "twilio"
    ? sendWhatsAppViaTwilio(opts)
    : sendWhatsAppViaMeta(opts);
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
 * Normalizes either provider's inbound webhook body into `{ from, text }`.
 * Both shapes are tried regardless of the configured provider so a stray
 * delivery during a provider switch still routes correctly.
 */
export function parseInboundWhatsApp(
  payload: unknown,
): { from: string; text: string } | null {
  return parseMetaInbound(payload) ?? parseTwilioInbound(payload);
}
