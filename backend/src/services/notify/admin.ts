import { env, has } from "@/lib/env";
import { sendAdminWhatsApp } from "@/services/whatsapp";
import { sendEmail } from "@/services/email/resend";

export type AdminNotifyResult = {
  ok: boolean;
  channel: "whatsapp" | "email" | "logged";
  error?: string;
};

/**
 * Sends an admin alert, preferring WhatsApp (whichever provider is
 * configured — Meta Cloud API or the Twilio sandbox) and falling back to
 * email when neither is configured or the send itself fails. Per the phase
 * spec, provider friction should degrade the channel, not the requirement.
 *
 * That fallback is load-bearing for Meta specifically: its 24-hour messaging
 * window closes silently, so an alert that can't be delivered as WhatsApp
 * still arrives by email with identical content. Final fallback is a console
 * log so this never throws and never blocks the caller (meeting finalization,
 * reminder sweep).
 */
export async function notifyAdmin(opts: {
  subject: string;
  message: string;
}): Promise<AdminNotifyResult> {
  if (has.whatsapp() && env.ADMIN_WHATSAPP_NUMBER) {
    const whatsapp = await sendAdminWhatsApp(opts.message);
    if (whatsapp.ok && whatsapp.mode === "sent") {
      return { ok: true, channel: "whatsapp" };
    }
    console.warn("[notify:admin] WhatsApp send failed, falling back to email:", whatsapp.error);
  }

  if (has.resend() && env.ADMIN_EMAIL) {
    const email = await sendEmail({
      to: env.ADMIN_EMAIL,
      subject: opts.subject,
      html: opts.message.replace(/\n/g, "<br/>"),
      text: opts.message,
    });
    if (email.ok && email.mode === "sent") {
      return { ok: true, channel: "email" };
    }
    return { ok: false, channel: "email", error: email.error };
  }

  console.info("[notify:admin] No WhatsApp or email configured — logging instead", {
    subject: opts.subject,
    messagePreview: opts.message.slice(0, 200),
  });
  return { ok: true, channel: "logged" };
}
