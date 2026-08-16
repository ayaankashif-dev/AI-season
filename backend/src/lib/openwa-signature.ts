import crypto from "node:crypto";
import type { Request } from "express";
import type { SignatureCheck } from "./meta-signature";

export type { SignatureCheck };

/**
 * Validates the OpenWA gateway's `X-OpenWA-Signature` header.
 *
 * Same threat model as the Meta/Twilio equivalents: the WhatsApp webhook is
 * mounted outside the service-token guard (a third party can't hold the
 * internal token) and it mutates state — an unsigned POST could park a lead
 * in do_not_contact or inject fake replies into the timeline.
 *
 * OpenWA's scheme (confirmed in its own webhook-delivery.service.ts):
 * HMAC-SHA256 over the RAW request body, keyed on the per-webhook secret set
 * at registration, hex-encoded, prefixed with "sha256=" — byte-for-byte the
 * same shape as Meta's, so the same rawBody stash in server.ts's
 * express.json `verify` hook covers this without any change there.
 */
export function verifyOpenWASignature(req: Request): SignatureCheck {
  const secret = process.env.OPENWA_WEBHOOK_SECRET;

  // Mirrors the Meta/Twilio clients' stance: no secret means nothing real is
  // configured to post here anyway, and local runs curl it by hand. Skipping
  // keeps the unconfigured path usable rather than 403-ing every request.
  if (!secret) {
    console.warn(
      "[openwa-signature] OPENWA_WEBHOOK_SECRET unset — accepting inbound WhatsApp webhook " +
        "WITHOUT signature verification. Set it before exposing this endpoint publicly.",
    );
    return { ok: true };
  }

  const header = req.get("X-OpenWA-Signature");
  if (!header) return { ok: false, reason: "missing X-OpenWA-Signature header" };

  const raw = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!raw) {
    return { ok: false, reason: "raw body unavailable — cannot verify signature" };
  }

  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "signature mismatch" };
  }

  return { ok: true };
}
