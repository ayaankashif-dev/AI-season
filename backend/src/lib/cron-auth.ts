import { env } from "./env";

/**
 * Cron callers send `Authorization: Bearer $CRON_SECRET`. When CRON_SECRET is
 * unset (local dev) the route stays open so the demo never blocks on config.
 *
 * Takes the raw header value rather than a Request so it works with Express
 * handlers, Inngest steps, and tests alike.
 */
export function isAuthorizedCron(authorizationHeader: string | undefined): boolean {
  const secret = env.CRON_SECRET;
  if (!secret) return true;

  return authorizationHeader === `Bearer ${secret}`;
}
