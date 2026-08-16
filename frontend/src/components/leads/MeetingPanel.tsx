"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { finalizeMeeting, forceMeetingReminderNow } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import type { MeetingWithContact } from "@/lib/types";
import { Calendar, Sparkles, CheckCircle2, Clock, ExternalLink, BellRing } from "lucide-react";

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
      setNotice("Meeting finalized — WhatsApp & email admin briefing dispatched.");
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
        `Reminder dispatched via ${result.channel}${result.sent ? "" : " (logged mode)"}.`,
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
    <section className="glass-card rounded-2xl p-6 border-violet-500/20">
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-violet-400 flex items-center gap-2">
          <Calendar className="w-4 h-4" />
          Autonomous Meeting Finalization &amp; Admin Briefing
        </h2>
        <span className="text-[11px] font-mono text-slate-400">
          Cal.com Integration
        </span>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {!meeting ? (
        <form onSubmit={handleSchedule} className="mt-4 space-y-3">
          <label htmlFor="scheduledAt" className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
            Pick Confirmed Meeting Time
          </label>
          <input
            id="scheduledAt"
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className="glass-input h-10 w-full rounded-xl px-3 text-xs font-mono text-white"
          />
          <button
            type="submit"
            disabled={isScheduling}
            className="btn-3d-primary h-9 px-5 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-40"
          >
            {isScheduling ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Finalizing & Dispatching Briefing…</span>
              </>
            ) : (
              <>
                <Calendar className="w-3.5 h-3.5" />
                <span>Confirm Meeting & Dispatch WhatsApp Briefing</span>
              </>
            )}
          </button>
        </form>
      ) : (
        <div className="mt-4 space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <span className="text-slate-400 font-mono">Scheduled Time</span>
              <p className="font-bold text-sm text-white mt-0.5">
                {new Date(meeting.scheduledAt).toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <span className="text-slate-400 font-mono">Prospect Attendee</span>
              <p className="font-bold text-sm text-white mt-0.5">
                {meeting.contactName ?? meeting.contactRole ?? "Lead Contact"}
              </p>
            </div>
          </div>

          {meeting.meetingLink && (
            <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
              <span className="text-slate-400 font-mono">Meeting Booking URL</span>
              <div className="mt-1 flex items-center justify-between">
                <a
                  href={meeting.meetingLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-indigo-400 hover:underline flex items-center gap-1"
                >
                  <span>{meeting.meetingLink}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <span
              className={cn(
                "rounded-full px-3 py-1 text-[11px] font-mono font-bold badge-3d",
                meeting.adminNotifiedAt
                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                  : "bg-slate-800 text-slate-400 border-slate-700",
              )}
            >
              {meeting.adminNotifiedAt ? "✓ WhatsApp Admin Alert Sent" : "Admin Alert Queued"}
            </span>
            <span
              className={cn(
                "rounded-full px-3 py-1 text-[11px] font-mono font-bold badge-3d",
                meeting.reminderSentAt
                  ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                  : "bg-amber-500/20 text-amber-300 border-amber-500/30",
              )}
            >
              {meeting.reminderSentAt
                ? `✓ 30-min Reminder Dispatched`
                : "⏳ 30-min Pre-Meeting Sweep Scheduled"}
            </span>
          </div>

          {meeting.briefingProblem && (
            <div className="rounded-xl border border-white/10 bg-slate-900/80 p-4 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-white text-xs">
                <BellRing className="w-3.5 h-3.5 text-violet-400" />
                <span>Executive Briefing Payload</span>
              </div>
              <p className="text-slate-300 font-mono">
                <strong className="text-slate-400">Target Problem: </strong>
                {meeting.briefingProblem}
              </p>
              <p className="text-slate-300 font-mono">
                <strong className="text-slate-400">Recommended Service: </strong>
                {meeting.briefingService}
              </p>
              {meeting.briefingObjections && (
                <p className="text-slate-300 font-mono">
                  <strong className="text-slate-400">Anticipated Objections: </strong>
                  {meeting.briefingObjections}
                </p>
              )}
            </div>
          )}

          <div className="border-t border-white/10 pt-3 flex items-center justify-between">
            <div>
              <p className="font-semibold text-slate-300 flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-400" />
                <span>Force 30-Min Meeting Briefing</span>
              </p>
              <p className="text-[11px] text-slate-500">
                Trigger the pre-meeting executive briefing to admin WhatsApp immediately.
              </p>
            </div>
            <button
              onClick={handleForceReminder}
              disabled={isReminding}
              className="btn-3d-secondary h-8 px-3 rounded-lg text-xs font-bold text-white cursor-pointer disabled:opacity-40"
            >
              {isReminding ? "Dispatching…" : "Dispatch Briefing Now"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
