import crypto from "node:crypto";
import type { Request } from "express";

/**
 * Validates Meta's `X-Hub-Signature-256` header.
 *
 * Same threat model as the Twilio equivalent: the WhatsApp webhook is mounted
 * outside the service-token guard (a third party can't hold the internal
 * token) and it mutates state — an unsigned POST could park a lead in
 * do_not_contact or inject fake replies into the timeline.
 *
 * Meta's scheme: HMAC-SHA256 over the RAW request body, keyed on the app
 * secret, hex-encoded, prefixed with "sha256=". The raw bytes matter — JSON
 * re-serialized from the parsed object will not match, which is why
 * server.ts stashes the buffer via express.json's `verify` hook.
 * https://developers.facebook.com/docs/graph-api/webhooks/getting-started#validate-payloads
 */
export type SignatureCheck = { ok: true } | { ok: false; reason: string };

export function verifyMetaSignature(req: Request): SignatureCheck {
  const appSecret = process.env.META_APP_SECRET;

  // Mirrors the Twilio client's stance: no credentials means nothing real is
  // configured to post here anyway, and local runs curl it by hand. Skipping
  // keeps the unconfigured path usable rather than 403-ing every request.
  if (!appSecret) {
    console.warn(
      "[meta-signature] META_APP_SECRET unset — accepting inbound WhatsApp webhook " +
        "WITHOUT signature verification. Set it before exposing this endpoint publicly.",
    );
    return { ok: true };
  }

  const header = req.get("X-Hub-Signature-256");
  if (!header) return { ok: false, reason: "missing X-Hub-Signature-256 header" };

  const raw = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!raw) {
    return { ok: false, reason: "raw body unavailable — cannot verify signature" };
  }

  const expected =
    "sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex");

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "signature mismatch" };
  }

  return { ok: true };
}
