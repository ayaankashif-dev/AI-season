import { env, has } from "@/lib/env";

export type WhatsAppSendResult = {
  ok: boolean;
  mode: "sent" | "logged";
  error?: string;
};

/**
 * Sends a WhatsApp message to the admin via the Twilio Sandbox. The admin's
 * own number must have joined the sandbox once beforehand (sending
 * "join <sandbox-code>" to the Twilio sandbox number from WhatsApp) — this
 * is a one-time manual step outside the app, documented in .env.example next
 * to TWILIO_WHATSAPP_FROM/ADMIN_WHATSAPP_NUMBER. Without that join, Twilio
 * will accept the API call but the message will never arrive, which looks
 * identical to a config problem — so this function surfaces Twilio's error
 * body verbatim rather than swallowing it.
 *
 * Degrades to a logged no-op (ok:true, mode:'logged') when Twilio isn't
 * configured, so callers can fall back to email without treating "not
 * configured" as a hard failure.
 */
export async function sendAdminWhatsApp(body: string): Promise<WhatsAppSendResult> {
  if (!has.twilio() || !env.ADMIN_WHATSAPP_NUMBER) {
    console.info("[whatsapp:twilio] Not configured — logging instead of sending", {
      bodyPreview: body.slice(0, 120),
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
      To: env.ADMIN_WHATSAPP_NUMBER,
      Body: body,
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

    return { ok: true, mode: "sent" };
  } catch (error) {
    console.error("[whatsapp:twilio] Send failed:", error);
    return {
      ok: false,
      mode: "sent",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
