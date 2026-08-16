import { Router, type Request, type Response } from "express";
import { asyncRoute } from "@/http/middleware";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { EVENTS, inngest } from "@/lib/inngest";

export const cronRouter = Router();

/**
 * Cron endpoints only dispatch the durable Inngest function — the query +
 * send logic lives in inngest/functions.ts so it gets retries and
 * observability instead of running inline in a request handler.
 *
 * They authenticate with CRON_SECRET rather than the service token, because
 * the caller is Vercel Cron (via the frontend's thin proxy route), not the
 * frontend's own server code. GET and POST both work so either a scheduler
 * or a manual curl can trigger a sweep.
 */
function dispatch(label: string, eventName: string) {
  return asyncRoute(async (req: Request, res: Response) => {
    if (!isAuthorizedCron(req.get("authorization"))) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }

    console.info(`[cron:${label}] tick`, { at: new Date().toISOString() });

    try {
      await inngest.send({ name: eventName });
      res.json({ ok: true, dispatched: 1 });
    } catch (error) {
      console.error(`[cron:${label}] Failed to dispatch:`, error);
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

cronRouter.all("/follow-up", dispatch("follow-up", EVENTS.followUpSweep));
cronRouter.all(
  "/meeting-reminder",
  dispatch("meeting-reminder", EVENTS.meetingReminderSweep),
);
