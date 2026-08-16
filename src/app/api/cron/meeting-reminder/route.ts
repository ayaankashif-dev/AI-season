import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { inngest, EVENTS } from "@/lib/inngest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Five-minute sweep: finds meetings starting within 30 minutes that have no
 * reminder yet and sends the briefing. This route only dispatches the
 * durable Inngest function (`meetingReminderSweep`) — the query + briefing
 * generation + notify logic lives there.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  console.info("[cron:meeting-reminder] tick", { at: new Date().toISOString() });

  try {
    await inngest.send({ name: EVENTS.meetingReminderSweep });
    return NextResponse.json({ ok: true, dispatched: 1 });
  } catch (error) {
    console.error("[cron:meeting-reminder] Failed to dispatch:", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
