import { inngest, EVENTS } from "@/lib/inngest";
import { runFollowUpSweep } from "@/modules/followUp";
import { runMeetingReminderSweep } from "@/modules/meetings";

/**
 * Durable follow-up sweep. Runs on Inngest's own hourly cron trigger —
 * scheduled by Inngest Cloud, not Vercel, so it's unaffected by Vercel plan
 * limits (Hobby caps Vercel Cron at once/day). Also still triggerable via the
 * `EVENTS.followUpSweep` event, which the /api/cron/follow-up route and the
 * "Force Follow-Up Now" dev button in the UI both use for on-demand runs.
 *
 * step.run wraps the actual work so a mid-sweep crash resumes rather than
 * re-sends already-sent follow-ups from scratch.
 */
export const followUpSweep = inngest.createFunction(
  { id: "follow-up-sweep", triggers: [{ cron: "0 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("run-follow-up-sweep", () => runFollowUpSweep());
    return result;
  },
);

export const followUpSweepOnDemand = inngest.createFunction(
  { id: "follow-up-sweep-on-demand", triggers: [{ event: EVENTS.followUpSweep }] },
  async ({ step }) => {
    const result = await step.run("run-follow-up-sweep", () => runFollowUpSweep());
    return result;
  },
);

/**
 * Five-minute meeting-reminder sweep. Same pattern: Inngest's own cron plus an
 * on-demand event twin for /api/cron/meeting-reminder and the "force reminder
 * now" dev trigger. Finds meetings starting within 30 minutes with no
 * reminder sent, generates a per-lead briefing, and notifies the admin.
 */
export const meetingReminderSweep = inngest.createFunction(
  { id: "meeting-reminder-sweep", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("run-meeting-reminder-sweep", () => runMeetingReminderSweep());
    return result;
  },
);

export const meetingReminderSweepOnDemand = inngest.createFunction(
  { id: "meeting-reminder-sweep-on-demand", triggers: [{ event: EVENTS.meetingReminderSweep }] },
  async ({ step }) => {
    const result = await step.run("run-meeting-reminder-sweep", () => runMeetingReminderSweep());
    return result;
  },
);

export const functions = [
  followUpSweep,
  followUpSweepOnDemand,
  meetingReminderSweep,
  meetingReminderSweepOnDemand,
];
