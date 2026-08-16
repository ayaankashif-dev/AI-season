import type { PipelineStage } from "@/services/db/schema";

export type StageConfig = {
  id: PipelineStage;
  label: string;
  description: string;
  /** Tailwind classes for the column accent bar and badge. */
  accent: string;
  badge: string;
};

/** Display order of the Kanban columns, left to right. */
export const PIPELINE_STAGES: StageConfig[] = [
  {
    id: "discovered",
    label: "Discovered",
    description: "Raw candidates returned by lead discovery",
    accent: "bg-slate-400",
    badge: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  {
    id: "potential",
    label: "Potential",
    description: "Passed the cheap filter, awaiting deep research",
    accent: "bg-sky-400",
    badge: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  },
  {
    id: "researching",
    label: "Researching",
    description: "Deep research agent is gathering evidence",
    accent: "bg-indigo-400",
    badge: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  },
  {
    id: "qualified",
    label: "Qualified",
    description: "Scored at or above the qualification threshold",
    accent: "bg-emerald-400",
    badge:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  },
  {
    id: "not_qualified",
    label: "Not Qualified",
    description: "Scored below threshold, with a stated reason",
    accent: "bg-zinc-400",
    badge: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
  },
  {
    id: "contacted",
    label: "Contacted",
    description: "Personalized outreach sent with a meeting link",
    accent: "bg-amber-400",
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  },
  {
    id: "interested",
    label: "Interested",
    description: "Replied positively or asked for a meeting",
    accent: "bg-orange-400",
    badge: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  },
  {
    id: "meeting_scheduled",
    label: "Meeting Scheduled",
    description: "Time confirmed, admin alerted, reminder queued",
    accent: "bg-violet-400",
    badge: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  },
  {
    id: "converted",
    label: "Converted",
    description: "Meeting held and deal won",
    accent: "bg-green-500",
    badge: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
  },
  {
    id: "not_interested",
    label: "Not Interested",
    description: "Declined after outreach",
    accent: "bg-rose-400",
    badge: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  },
  {
    id: "do_not_contact",
    label: "Do Not Contact",
    description: "Opted out — suppressed from all future sequences",
    accent: "bg-red-500",
    badge: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  },
];

export const STAGE_BY_ID = new Map(PIPELINE_STAGES.map((s) => [s.id, s]));
