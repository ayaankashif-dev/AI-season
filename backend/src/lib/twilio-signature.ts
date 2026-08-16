import crypto from "node:crypto";
import type { Request } from "express";

/**
 * Validates Twilio's `X-Twilio-Signature` header.
 *
 * The WhatsApp webhook is mounted outside the service-token guard (a third
 * party can't hold the internal token) and it mutates state — an unsigned POST
 * could park a lead in do_not_contact or inject fake replies into the
 * timeline. This is the only thing standing in front of it.
 *
 * Twilio's scheme: HMAC-SHA1 over the exact public URL it posted to, with the
 * POST body's form fields appended as key+value pairs sorted by key, keyed on
 * the account auth token, base64-encoded.
 * https://www.twilio.com/docs/usage/security#validating-requests
 */
export type SignatureCheck = { ok: true } | { ok: false; reason: string };

export function verifyTwilioSignature(req: Request): SignatureCheck {
  const authToken = process.env.TWILIO_AUTH_TOKEN;

  // No credentials means no real Twilio traffic can be reaching this endpoint
  // anyway (nothing is configured to send it), and demo/local runs post to it
  // by hand. Skipping keeps the unconfigured path usable rather than
  // rejecting every request with a confusing 403.
  if (!authToken) {
    console.warn(
      "[twilio-signature] TWILIO_AUTH_TOKEN unset — accepting inbound WhatsApp webhook " +
        "WITHOUT signature verification. Set it before exposing this endpoint publicly.",
    );
    return { ok: true };
  }

  const header = req.get("X-Twilio-Signature");
  if (!header) return { ok: false, reason: "missing X-Twilio-Signature header" };

  const expected = computeSignature(authToken, publicUrlFor(req), req.body);

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "signature mismatch" };
  }

  return { ok: true };
}

/**
 * Twilio signs the URL exactly as it dialed it. Behind Railway's proxy the
 * reconstructed value depends on `trust proxy` and the X-Forwarded-* headers
 * being intact; TWILIO_WEBHOOK_URL is the escape hatch for when it isn't (a
 * mismatch here shows up as a signature failure with a valid signature, which
 * is otherwise very hard to diagnose).
 */
function publicUrlFor(req: Request): string {
  const override = process.env.TWILIO_WEBHOOK_URL;
  if (override) return override;
  return `${req.protocol}://${req.get("host") ?? ""}${req.originalUrl}`;
}

function computeSignature(authToken: string, url: string, body: unknown): string {
  let payload = url;

  if (body && typeof body === "object" && !Array.isArray(body)) {
    const params = body as Record<string, unknown>;
    for (const key of Object.keys(params).sort()) {
      payload += key + String(params[key] ?? "");
    }
  }

  return crypto.createHmac("sha1", authToken).update(payload, "utf8").digest("base64");
}
