"use server";

import { eq, asc } from "drizzle-orm";
import { db } from "@/services/db";
import { longTermMemory, type MemoryEvent } from "@/services/db/schema";

/**
 * Reads the append-only event log for a lead — this is what the lead detail
 * timeline renders from, not current-state columns. Chronological (oldest
 * first) so it reads top-to-bottom as a story.
 */
export async function getTimelineForLead(leadId: string): Promise<MemoryEvent[]> {
  return db
    .select()
    .from(longTermMemory)
    .where(eq(longTermMemory.leadId, leadId))
    .orderBy(asc(longTermMemory.createdAt));
}
