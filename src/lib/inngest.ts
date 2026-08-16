import { Inngest } from "inngest";

export const inngest = new Inngest({ id: "nexaflow-sales-agent" });

/** Event names the pipeline dispatches. Payload shapes land in later phases. */
export const EVENTS = {
  runPipeline: "nexaflow/pipeline.run",
  followUpSweep: "nexaflow/follow-up.sweep",
  meetingReminderSweep: "nexaflow/meeting-reminder.sweep",
} as const;
