import { env } from "./env";

/**
 * Plus-addressing reply-to, e.g. sales+<leadId>@nexaflow.ai — lets the inbound
 * webhook route a reply back to the right lead without real thread tracking.
 * Server-only: reads env, so keep this out of anything a client component
 * imports (e.g. lib/utils.ts).
 */
export function buildReplyToAddress(leadId: string): string {
  const [local, domain] = env.FROM_EMAIL.split("@");
  if (!domain) return env.FROM_EMAIL;
  return `${local}+${leadId}@${domain}`;
}

/** Extracts a lead id embedded via buildReplyToAddress from a recipient address. */
export function extractLeadIdFromAddress(address: string): string | null {
  const match = address.match(
    /\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})@/i,
  );
  return match ? match[1] : null;
}
