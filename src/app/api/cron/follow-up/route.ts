import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { inngest, EVENTS } from "@/lib/inngest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hourly sweep: finds `contacted` leads with no reply after 3 days and
 * dispatches the follow-up job. This route only triggers the durable
 * Inngest function (`followUpSweep` in src/inngest/functions.ts) — the
 * actual query + send logic lives there so it gets retries/observability
 * instead of running inline in a serverless function.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  console.info("[cron:follow-up] tick", { at: new Date().toISOString() });

  try {
    await inngest.send({ name: EVENTS.followUpSweep });
    return NextResponse.json({ ok: true, dispatched: 1 });
  } catch (error) {
    console.error("[cron:follow-up] Failed to dispatch:", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
