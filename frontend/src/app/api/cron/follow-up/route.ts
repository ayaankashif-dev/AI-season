import { forwardCron } from "../forward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hourly sweep trigger. Vercel Cron can only call paths on its own
 * deployment, so this route exists purely to forward the tick to the Railway
 * backend's /api/cron/follow-up, which dispatches the durable Inngest
 * function. No pipeline logic lives here.
 */
export async function GET(request: Request) {
  return forwardCron(request, "follow-up");
}
