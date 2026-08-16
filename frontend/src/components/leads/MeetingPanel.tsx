"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { finalizeMeeting, forceMeetingReminderNow } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import type { MeetingWithContact } from "@/lib/types";

function toLocalInputValue(date: Date): string {
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60 * 1000);
  return local.toISOString().slice(0, 16);
}

export function MeetingPanel({
  leadId,
  stage,
  initialMeeting,
}: {
  leadId: string;
  stage: string;
  initialMeeting: MeetingWithContact | null;
}) {
  const router = useRouter();
  const [meeting, setMeeting] = useState(initialMeeting);
  const [scheduledAt, setScheduledAt] = useState(toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000)));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isScheduling, startScheduling] = useTransition();
  const [isReminding, startReminding] = useTransition();

  function handleSchedule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    startScheduling(async () => {
      const result = await finalizeMeeting({
        leadId,
        scheduledAt: new Date(scheduledAt).toISOString(),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // Optimistic local placeholder — router.refresh() below pulls the full
      // row from the backend; this just gets the "meeting exists" UI to show
      // immediately. Timestamps are ISO strings on the wire (lib/types.ts).
      const now = new Date().toISOString();
      setMeeting((prev) =>
        prev ?? {
          id: result.meetingId,
          leadId,
          contactId: null,
          scheduledAt: new Date(scheduledAt).toISOString(),
          meetingLink: "",
          briefingProblem: null,
          briefingService: null,
          briefingObjections: null,
          adminNotifiedAt: now,
          reminderSentAt: null,
          createdAt: now,
          contactName: null,
          contactRole: null,
        },
      );
      setNotice("Meeting scheduled — admin notified.");
      router.refresh();
    });
  }

  function handleForceReminder() {
    if (!meeting) return;
    setError(null);
    setNotice(null);

    startReminding(async () => {
      const result = await forceMeetingReminderNow({ meetingId: meeting.id });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNotice(
        `Reminder sent via ${result.channel}${result.sent ? "" : " (delivery reported a failure — check logs)"}.`,
      );
      setMeeting((prev) =>
        prev ? { ...prev, reminderSentAt: new Date().toISOString() } : prev,
      );
    });
  }

  if (!meeting && stage !== "interested") {
    return null;
  }

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Meeting
      </h2>

      {error && (
        <div className="mt-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400">
          {notice}
        </div>
      )}

      {!meeting ? (
        <form onSubmit={handleSchedule} className="mt-3 space-y-2">
          <label htmlFor="scheduledAt" className="text-xs font-medium">
            Pick a time
          </label>
          <input
            id="scheduledAt"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <button
            type="submit"
            disabled={isScheduling}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {isScheduling ? "Scheduling…" : "📅 Confirm Meeting"}
          </button>
        </form>
      ) : (
        <div className="mt-3 space-y-3 text-sm">
          <dl className="space-y-1.5">
            <div>
              <dt className="text-xs text-muted-foreground">Time</dt>
              <dd className="font-medium">{new Date(meeting.scheduledAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">With</dt>
              <dd>{meeting.contactName ?? meeting.contactRole ?? "Unknown"}</dd>
            </div>
            {meeting.meetingLink && (
              <div>
                <dt className="text-xs text-muted-foreground">Link</dt>
                <dd>
                  <a
                    href={meeting.meetingLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    {meeting.meetingLink}
                  </a>
                </dd>
              </div>
            )}
          </dl>

          <div className="flex flex-wrap gap-2 text-xs">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 font-medium",
                meeting.adminNotifiedAt
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                  : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
              )}
            >
              {meeting.adminNotifiedAt ? "✅ Admin notified" : "Admin not notified yet"}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 font-medium",
                meeting.reminderSentAt
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
              )}
            >
              {meeting.reminderSentAt
                ? `✅ Reminder sent ${new Date(meeting.reminderSentAt).toLocaleTimeString()}`
                : "⏳ Reminder pending"}
            </span>
          </div>

          {meeting.briefingProblem && (
            <div className="rounded-md border bg-background p-3 text-xs">
              <p className="font-medium">Last briefing sent</p>
              <p className="mt-1">
                <span className="text-muted-foreground">Problem: </span>
                {meeting.briefingProblem}
              </p>
              <p className="mt-1">
                <span className="text-muted-foreground">Service: </span>
                {meeting.briefingService}
              </p>
              <p className="mt-1">
                <span className="text-muted-foreground">Objections: </span>
                {meeting.briefingObjections}
              </p>
            </div>
          )}

          <div className="border-t pt-3">
            <p className="text-xs font-medium">⏰ Force Reminder Now</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Dev tool — bypasses the 30-minute window to demo the briefing immediately.
            </p>
            <button
              onClick={handleForceReminder}
              disabled={isReminding}
              className="mt-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
            >
              {isReminding ? "Sending…" : "Send Reminder Now"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
