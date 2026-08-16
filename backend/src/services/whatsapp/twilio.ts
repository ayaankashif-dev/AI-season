import { env, has } from "@/lib/env";
import { normalizeWhatsAppNumber, type WhatsAppSendResult } from "./types";

/**
 * Sends a WhatsApp message through the Twilio Sandbox.
 *
 * Sandbox constraint that matters for every caller: the destination number
 * must have joined the sandbox once beforehand (sending "join <sandbox-code>"
 * to the Twilio sandbox number from WhatsApp). Without that join Twilio
 * accepts the API call and the message never arrives — indistinguishable from
 * a config problem — so Twilio's error body is surfaced verbatim rather than
 * swallowed.
 *
 * Degrades to a logged no-op (ok:true, mode:'logged') when Twilio isn't
 * configured, so callers can treat "not configured" as a soft outcome rather
 * than a failure.
 */
export async function sendWhatsAppViaTwilio(opts: {
  to: string;
  body: string;
}): Promise<WhatsAppSendResult> {
  const to = normalizeWhatsAppNumber(opts.to);
  if (!to) {
    return { ok: false, mode: "sent", error: `Invalid WhatsApp number: ${opts.to}` };
  }

  if (!has.twilio()) {
    console.info("[whatsapp:twilio] Not configured — logging instead of sending", {
      to,
      bodyPreview: opts.body.slice(0, 120),
    });
    return { ok: true, mode: "logged" };
  }

  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`;
    const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString(
      "base64",
    );

    const form = new URLSearchParams({
      From: env.TWILIO_WHATSAPP_FROM || "whatsapp:+14155238886",
      To: to,
      Body: opts.body,
    });

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(`Twilio API returned ${response.status}: ${errBody}`);
    }

    const payload = (await response.json().catch(() => ({}))) as { sid?: string };
    return { ok: true, mode: "sent", sid: payload.sid };
  } catch (error) {
    console.error("[whatsapp:twilio] Send failed:", error);
    return {
      ok: false,
      mode: "sent",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Twilio's inbound webhook is form-encoded with `From` / `Body` at the top
 * level — flat, unlike Meta's nested envelope. Returned in the same shape as
 * parseMetaInbound so the webhook route can stay provider-agnostic.
 */
export function parseTwilioInbound(
  payload: unknown,
): { from: string; text: string } | null {
  if (!payload || typeof payload !== "object") return null;

  const body = payload as Record<string, unknown>;
  const from = typeof body.From === "string" ? body.From : null;
  const text = typeof body.Body === "string" ? body.Body.trim() : "";

  if (!from || text.length === 0) return null;
  return { from, text };
}
