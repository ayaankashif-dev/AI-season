import { env } from "./env";

/**
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. When CRON_SECRET is
 * unset (local dev) the route stays open so the demo never blocks on config.
 */
export function isAuthorizedCron(request: Request): boolean {
  const secret = env.CRON_SECRET;
  if (!secret) return true;

  const header = request.headers.get("authorization");
  return header === `Bearer ${secret}`;
}
