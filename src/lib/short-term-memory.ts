import { eq, desc } from "drizzle-orm";
import { db } from "@/services/db";
import { shortTermMemory } from "@/services/db/schema";
import type { Evidence } from "@/agents/nodes/deepResearch.node";
import type { QualificationResult } from "@/agents/nodes/qualification.node";
import type { ServiceMatchResult } from "@/agents/nodes/serviceMatch.node";

/**
 * LangGraph-equivalent run state for the research -> qualify -> service-match
 * -> decision-maker sequence (the pipeline's longest multi-step per-lead
 * run). A snapshot is written after each step completes; if the process
 * dies mid-run (serverless timeout, crash), the next invocation for the same
 * lead loads the snapshot and resumes from the first incomplete step instead
 * of re-doing (and re-billing) work that already finished.
 */
export type QualificationSnapshot = {
  step: "research" | "qualification" | "service_match" | "decision_maker" | "done";
  evidence?: Evidence[];
  qualification?: QualificationResult;
  matchedService?: ServiceMatchResult;
};

/** One in-flight snapshot per lead — a fresh save replaces any prior one. */
export async function saveSnapshot(
  leadId: string,
  graphRunId: string,
  state: QualificationSnapshot,
): Promise<void> {
  try {
    await db.delete(shortTermMemory).where(eq(shortTermMemory.leadId, leadId));
    await db.insert(shortTermMemory).values({ leadId, graphRunId, state });
  } catch (error) {
    console.error(`[memory:short-term] Failed to save snapshot for lead ${leadId}:`, error);
  }
}

export async function loadSnapshot(
  leadId: string,
): Promise<{ graphRunId: string; state: QualificationSnapshot } | null> {
  const [row] = await db
    .select()
    .from(shortTermMemory)
    .where(eq(shortTermMemory.leadId, leadId))
    .orderBy(desc(shortTermMemory.updatedAt))
    .limit(1);

  if (!row) return null;
  return { graphRunId: row.graphRunId, state: row.state as QualificationSnapshot };
}

/** Called once the run reaches a terminal state — the snapshot's job is done. */
export async function clearSnapshot(leadId: string): Promise<void> {
  try {
    await db.delete(shortTermMemory).where(eq(shortTermMemory.leadId, leadId));
  } catch (error) {
    console.error(`[memory:short-term] Failed to clear snapshot for lead ${leadId}:`, error);
  }
}
