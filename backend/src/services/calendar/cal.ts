import { randomUUID } from "crypto";
import { env, has } from "@/lib/env";

type EventTypeMeta = { username: string; slug: string };

// Cached for the process lifetime — this is metadata about which event type
// to book (username/slug), NOT a booking link. A fresh link/token is still
// generated on every call; caching the link itself is exactly what this
// module must avoid.
let cachedEventTypeMeta: EventTypeMeta | null | undefined;

/**
 * Generates a NEW meeting/booking link on every call — never reuses a single
 * static link across emails, so a lead's follow-up sequence and any other
 * lead's outreach each get their own link. Falls back to a deterministic
 * but still per-call-unique placeholder when Cal.com isn't configured.
 */
export async function generateMeetingLink(opts: {
  leadId: string;
  contactId?: string | null;
}): Promise<string> {
  const token = `${opts.leadId.slice(0, 8)}-${randomUUID().slice(0, 8)}`;

  if (has.calcom()) {
    try {
      const meta = await getEventTypeMeta();
      if (meta) {
        return `https://cal.com/${meta.username}/${meta.slug}?ref=${token}`;
      }
    } catch (error) {
      console.warn("[calendar:cal] Cal.com lookup failed, using placeholder link:", error);
    }
  }

  return `https://cal.com/nexaflow/demo-${token}`;
}

/**
 * Cal.com's v1 API (apiKey query param) was decommissioned — confirmed via a
 * live 410 "API v1 has been decommissioned" response. v2 uses Bearer auth
 * plus a required `cal-api-version` header and wraps the list in `{ data }`
 * instead of `{ event_types }`; the per-event-type shape (id, slug,
 * users[].username) is otherwise the same.
 */
async function getEventTypeMeta(): Promise<EventTypeMeta | null> {
  if (cachedEventTypeMeta !== undefined) return cachedEventTypeMeta;

  try {
    const response = await fetch("https://api.cal.com/v2/event-types", {
      headers: {
        Authorization: `Bearer ${env.CAL_COM_API_KEY}`,
        "cal-api-version": "2024-06-14",
      },
    });
    if (!response.ok) {
      cachedEventTypeMeta = null;
      return null;
    }

    const data = (await response.json()) as {
      data?: Array<{ id: number; slug: string; users?: Array<{ username: string }> }>;
    };

    const match = env.CAL_COM_EVENT_TYPE_ID
      ? data.data?.find((et) => String(et.id) === env.CAL_COM_EVENT_TYPE_ID)
      : data.data?.[0];

    const username = match?.users?.[0]?.username;
    if (!match || !username) {
      cachedEventTypeMeta = null;
      return null;
    }

    cachedEventTypeMeta = { username, slug: match.slug };
    return cachedEventTypeMeta;
  } catch (error) {
    console.warn("[calendar:cal] Failed to fetch event type metadata:", error);
    cachedEventTypeMeta = null;
    return null;
  }
}
