import type { MemoryEvent } from "@/lib/types";

const EVENT_META: Record<string, { icon: string; label: string }> = {
  research: { icon: "🔍", label: "Research gathered" },
  score_update: { icon: "🎯", label: "Qualification scored" },
  service_matched: { icon: "🧩", label: "Service matched" },
  contacts_found: { icon: "👥", label: "Decision-makers identified" },
  email_sent: { icon: "✉️", label: "Email sent" },
  whatsapp_sent: { icon: "📱", label: "WhatsApp sent" },
  reply: { icon: "💬", label: "Reply received" },
  opted_out: { icon: "🚫", label: "Opted out" },
  meeting_scheduled: { icon: "📅", label: "Meeting scheduled" },
  reminder_sent: { icon: "⏰", label: "Reminder sent" },
};

function summarize(event: MemoryEvent): string {
  const payload = (event.payload ?? {}) as Record<string, unknown>;

  switch (event.eventType) {
    case "research":
      return `${payload.evidenceCount ?? "?"} evidence item(s) gathered`;
    case "score_update":
      return payload.qualified
        ? `Qualified — ${payload.score}%`
        : `Not qualified — ${payload.score}%`;
    case "service_matched":
      return String(payload.serviceName ?? "");
    case "contacts_found":
      return `${payload.count ?? "?"} contact(s) — ${Array.isArray(payload.roles) ? payload.roles.join(", ") : ""}`;
    case "email_sent":
      return `#${payload.sequenceNumber ?? "?"} "${payload.subject ?? ""}" (${payload.mode ?? "sent"})`;
    case "whatsapp_sent":
      return `#${payload.sequenceNumber ?? "?"} to ${String(payload.toNumber ?? "").replace(/^whatsapp:/, "")} (${payload.mode ?? "sent"})`;
    case "reply":
      return `Classified as ${payload.category ?? "unknown"}${payload.stageChangedTo ? ` → moved to ${payload.stageChangedTo}` : ""}`;
    case "opted_out":
      return `STOP received via ${payload.channel ?? "unknown"} — moved to do_not_contact`;
    case "meeting_scheduled":
      return payload.scheduledAt
        ? new Date(String(payload.scheduledAt)).toLocaleString()
        : "";
    case "reminder_sent":
      return `Sent via ${payload.channel ?? "unknown"}`;
    default:
      return "";
  }
}

export function Timeline({ events }: { events: MemoryEvent[] }) {
  if (events.length === 0) {
    return (
      <section className="rounded-lg border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Timeline
        </h2>
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing logged yet — the timeline fills in as the pipeline runs (research, scoring,
          service match, contacts, outreach, replies, meeting).
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Timeline
      </h2>
      <ol className="mt-4 space-y-4">
        {events.map((event, i) => {
          const meta = EVENT_META[event.eventType] ?? { icon: "•", label: event.eventType };
          return (
            <li key={event.id} className="relative flex gap-3 pl-1">
              <div className="flex flex-col items-center">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-xs">
                  {meta.icon}
                </span>
                {i < events.length - 1 && <span className="mt-1 w-px flex-1 bg-border" />}
              </div>
              <div className="pb-2 text-sm">
                <div className="flex items-baseline gap-2">
                  <span className="font-medium">{meta.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {event.createdAt ? new Date(event.createdAt).toLocaleString() : ""}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{summarize(event)}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
