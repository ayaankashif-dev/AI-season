import { forwardCron } from "../forward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Five-minute sweep trigger — forwards to the Railway backend, which
 * dispatches the durable meeting-reminder Inngest function.
 */
export async function GET(request: Request) {
  return forwardCron(request, "meeting-reminder");
}
