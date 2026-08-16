/**
 * Shared shapes for the WhatsApp providers (Twilio sandbox, Meta Cloud API,
 * self-hosted OpenWA gateway).
 */

export type WhatsAppProvider = "meta" | "twilio" | "openwa" | "none";

export type WhatsAppSendResult = {
  ok: boolean;
  mode: "sent" | "logged";
  /** Provider message id — Twilio SID, Meta's wamid, or OpenWA's messageId. */
  sid?: string;
  error?: string;
};

/**
 * Normalizes a number into the canonical `whatsapp:+E164` form used everywhere
 * internally — contacts.whatsapp_number is stored in it, and both providers'
 * inbound payloads are normalized into it, so resolving an inbound sender to a
 * lead stays a plain equality lookup with no per-provider massaging.
 *
 * The `whatsapp:` prefix is Twilio-flavoured but it is the persisted form, so
 * it stays canonical regardless of provider; the Meta client strips it when
 * calling the Graph API (which wants bare digits).
 *
 * Returns null for anything that can't be coerced (too few digits, letters,
 * empty), so callers can reject bad input instead of sending to a mangled
 * destination.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;

  const withoutPrefix = raw.trim().replace(/^whatsapp:/i, "");
  // Keep a leading '+' but drop spaces, dashes, parens that people paste in.
  const digits = withoutPrefix.replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return null;

  return `whatsapp:+${digits}`;
}

/** Bare digits, the form Meta's Graph API expects for `to`. */
export function toGraphApiNumber(normalized: string): string {
  return normalized.replace(/^whatsapp:\+?/i, "");
}
