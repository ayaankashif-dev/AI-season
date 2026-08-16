import { inngest, EVENTS } from "@/lib/inngest";
import { runFollowUpSweep } from "@/actions/followUp.actions";
import { runMeetingReminderSweep } from "@/actions/meetings.actions";

/**
 * Durable follow-up sweep. Triggered by the event the Vercel Cron route
 * (`/api/cron/follow-up`) sends every hour — Inngest handles retries/
 * observability for what would otherwise be a long-running loop inside a
 * serverless function.
 *
 * step.run wraps the actual work so a mid-sweep crash resumes rather than
 * re-sends already-sent follow-ups from scratch.
 */
export const followUpSweep = inngest.createFunction(
  { id: "follow-up-sweep", triggers: [{ event: EVENTS.followUpSweep }] },
  async ({ step }) => {
    const result = await step.run("run-follow-up-sweep", () => runFollowUpSweep());
    return result;
  },
);

/**
 * Five-minute meeting-reminder sweep. Triggered by /api/cron/meeting-reminder.
 * Finds meetings starting within 30 minutes with no reminder sent, generates
 * a per-lead briefing, and notifies the admin.
 */
export const meetingReminderSweep = inngest.createFunction(
  { id: "meeting-reminder-sweep", triggers: [{ event: EVENTS.meetingReminderSweep }] },
  async ({ step }) => {
    const result = await step.run("run-meeting-reminder-sweep", () => runMeetingReminderSweep());
    return result;
  },
);

export const functions = [followUpSweep, meetingReminderSweep];
