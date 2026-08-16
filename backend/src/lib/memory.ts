import { db } from "@/services/db";
import { longTermMemory } from "@/services/db/schema";

/**
 * Append-only event log types — mirrors the schema comment: "company
 * history, contacts, emails, replies, objections, lead scores, follow-ups,
 * meetings, and final sales status" as a queryable timeline per lead,
 * independent of any single table's current-state view. The lead detail
 * timeline renders FROM this log, not from current-state columns.
 */
export type MemoryEventType =
  | "research"
  | "score_update"
  | "service_matched"
  | "contacts_found"
  | "email_sent"
  | "whatsapp_sent"
  | "reply"
  | "opted_out"
  | "meeting_scheduled"
  | "reminder_sent";

/**
 * Logs a long-term-memory event. Deliberately non-throwing: this is an
 * observability side channel, not part of the pipeline's correctness path —
 * a logging failure must never abort a research/qualification/outreach step.
 */
export async function logEvent(
  leadId: string,
  eventType: MemoryEventType,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(longTermMemory).values({ leadId, eventType, payload });
  } catch (error) {
    console.error(`[memory] Failed to log '${eventType}' for lead ${leadId}:`, error);
  }
}
