import { env, has } from "@/lib/env";

export type SendEmailResult = {
  ok: boolean;
  id: string;
  mode: "sent" | "logged";
  error?: string;
};

/**
 * Sends via the Resend REST API. When no RESEND_API_KEY is configured, logs
 * the email instead of sending and returns ok:true in "logged" mode — the
 * pipeline must be able to complete a full demo run (draft -> approve ->
 * "Contacted") with zero third-party keys.
 */
export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}): Promise<SendEmailResult> {
  if (!has.resend()) {
    console.info("[email:resend] No RESEND_API_KEY configured — logging instead of sending", {
      to: opts.to,
      subject: opts.subject,
    });
    return { ok: true, id: `logged-${Date.now()}`, mode: "logged" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.FROM_EMAIL,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        reply_to: opts.replyTo,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(`Resend API returned ${response.status}: ${errBody}`);
    }

    const data = (await response.json()) as { id: string };
    return { ok: true, id: data.id, mode: "sent" };
  } catch (error) {
    console.error("[email:resend] Send failed:", error);
    return {
      ok: false,
      id: "",
      mode: "sent",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
