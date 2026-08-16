import type { MemoryEvent } from "@/lib/types";
import { Sparkles, Clock } from "lucide-react";

const EVENT_META: Record<string, { icon: string; label: string; color: string }> = {
  research: { icon: "🔍", label: "Research gathered", color: "bg-sky-500/20 border-sky-500/40 text-sky-300" },
  score_update: { icon: "🎯", label: "Qualification scored", color: "bg-emerald-500/20 border-emerald-500/40 text-emerald-300" },
  service_matched: { icon: "🧩", label: "Service matched", color: "bg-indigo-500/20 border-indigo-500/40 text-indigo-300" },
  contacts_found: { icon: "👥", label: "Decision-makers identified", color: "bg-purple-500/20 border-purple-500/40 text-purple-300" },
  email_sent: { icon: "✉️", label: "Email outreach sent", color: "bg-amber-500/20 border-amber-500/40 text-amber-300" },
  whatsapp_sent: { icon: "📱", label: "WhatsApp outreach sent", color: "bg-emerald-500/20 border-emerald-500/40 text-emerald-300" },
  reply: { icon: "💬", label: "Prospect reply classified", color: "bg-indigo-500/20 border-indigo-500/40 text-indigo-300" },
  opted_out: { icon: "🚫", label: "Opted out / STOP", color: "bg-rose-500/20 border-rose-500/40 text-rose-300" },
  meeting_scheduled: { icon: "📅", label: "Meeting scheduled", color: "bg-violet-500/20 border-violet-500/40 text-violet-300" },
  reminder_sent: { icon: "⏰", label: "30-min reminder dispatched", color: "bg-amber-500/20 border-amber-500/40 text-amber-300" },
};

function summarize(event: MemoryEvent): string {
  const payload = (event.payload ?? {}) as Record<string, unknown>;

  switch (event.eventType) {
    case "research":
      return `${payload.evidenceCount ?? "?"} intelligence evidence item(s) retrieved and indexed.`;
    case "score_update":
      return payload.qualified
        ? `Passed qualification threshold with confidence ${payload.score}%`
        : `Disqualified with confidence ${payload.score}%`;
    case "service_matched":
      return `Matched to: ${String(payload.serviceName ?? "")}`;
    case "contacts_found":
      return `${payload.count ?? "?"} contact(s) discovered — ${Array.isArray(payload.roles) ? payload.roles.join(", ") : ""}`;
    case "email_sent":
      return `#${payload.sequenceNumber ?? "?"} "${payload.subject ?? ""}" (${payload.mode ?? "sent"})`;
    case "whatsapp_sent":
      return `#${payload.sequenceNumber ?? "?"} to ${String(payload.toNumber ?? "").replace(/^whatsapp:/, "")} (${payload.mode ?? "sent"})`;
    case "reply":
      return `Classified as ${payload.category ?? "unknown"}${payload.stageChangedTo ? ` → stage moved to ${payload.stageChangedTo}` : ""}`;
    case "opted_out":
      return `STOP received via ${payload.channel ?? "unknown"} — moved to do_not_contact suppression`;
    case "meeting_scheduled":
      return payload.scheduledAt
        ? `Confirmed for: ${new Date(String(payload.scheduledAt)).toLocaleString()}`
        : "Meeting booked successfully.";
    case "reminder_sent":
      return `Dispatched via ${payload.channel ?? "unknown"}`;
    default:
      return "";
  }
}

export function Timeline({ events }: { events: MemoryEvent[] }) {
  if (events.length === 0) {
    return (
      <section className="glass-card rounded-2xl p-6">
        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
          <Clock className="w-4 h-4 text-indigo-400" />
          Autonomous Event History
        </h2>
        <p className="mt-3 text-xs text-slate-500 font-mono">
          No pipeline events recorded yet. Events populate continuously as research, scoring, matching, outreach, and reply classifications execute.
        </p>
      </section>
    );
  }

  return (
    <section className="glass-card rounded-2xl p-6">
      <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
          <Sparkles className="w-4 h-4" />
          Autonomous Event Timeline ({events.length})
        </h2>
        <span className="text-[11px] font-mono text-slate-400">
          Long-Term Memory Log
        </span>
      </div>

      <ol className="space-y-4 relative before:absolute before:left-4 before:top-2 before:bottom-2 before:w-px before:bg-gradient-to-b before:from-indigo-500 before:via-purple-500 before:to-slate-800">
        {events.map((event) => {
          const meta = EVENT_META[event.eventType] ?? {
            icon: "•",
            label: event.eventType,
            color: "bg-slate-800 border-slate-700 text-slate-300",
          };
          return (
            <li key={event.id} className="relative flex gap-4 items-start pl-1">
              <div className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border bg-slate-950 text-xs shadow-[0_0_10px_rgba(0,0,0,0.5)]">
                <span>{meta.icon}</span>
              </div>
              <div className="card-3d flex-1 rounded-xl border border-white/5 bg-slate-900/60 p-3 shadow-inner">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold text-xs text-white">{meta.label}</span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {event.createdAt ? new Date(event.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ""}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300 font-mono">{summarize(event)}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
