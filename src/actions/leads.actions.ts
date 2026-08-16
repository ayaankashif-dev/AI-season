"use server";

import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/services/db";
import { leads, icps, type Lead } from "@/services/db/schema";
import { discoverCandidates } from "@/agents/nodes/discovery.node";
import { cheapFilter } from "@/agents/nodes/cheapFilter.node";
import { getIcp } from "./icp.actions";
import type { ActionResult } from "./knowledge.actions";

// ---------------------------------------------------------------------------
// In-memory job tracker. In production this would be Redis or a DB table,
// but for the demo keeping it in-process is simpler and avoids extra deps.
// ---------------------------------------------------------------------------

export type JobStatus = {
  id: string;
  icpId: string;
  status: "running" | "completed" | "failed";
  leadsFound: number;
  totalCandidates: number;
  error?: string;
  startedAt: number;
  completedAt?: number;
};

const jobs = new Map<string, JobStatus>();

/** Start lead discovery: returns a jobId immediately (non-blocking). */
export async function startLeadDiscovery(input: {
  icpId: string;
}): Promise<ActionResult<{ jobId: string }>> {
  try {
    const icp = await getIcp(input.icpId);
    if (!icp) return { ok: false, error: "ICP not found" };

    const jobId = randomUUID();
    const job: JobStatus = {
      id: jobId,
      icpId: input.icpId,
      status: "running",
      leadsFound: 0,
      totalCandidates: 0,
      startedAt: Date.now(),
    };
    jobs.set(jobId, job);

    // Fire-and-forget: run the pipeline asynchronously
    runDiscoveryPipeline(jobId, icp).catch((err) => {
      console.error("[leads:pipeline] Unhandled error:", err);
      const j = jobs.get(jobId);
      if (j) {
        j.status = "failed";
        j.error = err instanceof Error ? err.message : String(err);
        j.completedAt = Date.now();
      }
    });

    return { ok: true, jobId };
  } catch (error) {
    console.error("[action:startLeadDiscovery]", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Poll endpoint helper: get job status. */
export async function getDiscoveryJobStatus(
  jobId: string,
): Promise<JobStatus | null> {
  return jobs.get(jobId) ?? null;
}

/** Fetch all leads for the pipeline board. */
export async function getLeadsForPipeline(
  companyId: string,
): Promise<
  Array<
    Pick<
      Lead,
      | "id"
      | "prospectName"
      | "stage"
      | "qualificationScore"
      | "industry"
      | "cheapFilterPassed"
      | "cheapFilterReason"
      | "qualificationRationale"
      | "notQualifiedReason"
      | "blurb"
      | "website"
    >
  >
> {
  return db
    .select({
      id: leads.id,
      prospectName: leads.prospectName,
      stage: leads.stage,
      qualificationScore: leads.qualificationScore,
      industry: leads.industry,
      cheapFilterPassed: leads.cheapFilterPassed,
      cheapFilterReason: leads.cheapFilterReason,
      qualificationRationale: leads.qualificationRationale,
      notQualifiedReason: leads.notQualifiedReason,
      blurb: leads.blurb,
      website: leads.website,
    })
    .from(leads)
    .where(eq(leads.companyId, companyId));
}

// ---------------------------------------------------------------------------
// Background pipeline
// ---------------------------------------------------------------------------

async function runDiscoveryPipeline(
  jobId: string,
  icp: typeof icps.$inferSelect,
) {
  const job = jobs.get(jobId)!;

  // 1. Discover candidate companies
  const candidates = await discoverCandidates(icp);
  job.totalCandidates = candidates.length;

  // 2. Cheap filter each candidate (sequentially to avoid rate limits)
  for (const candidate of candidates) {
    try {
      const result = await cheapFilter(icp, {
        name: candidate.name,
        blurb: candidate.blurb,
      });

      if (result.pass) {
        // Persist as a lead with stage='potential'
        await db.insert(leads).values({
          companyId: icp.companyId,
          icpId: icp.id,
          prospectName: candidate.name,
          website: candidate.website,
          industry: candidate.industry,
          blurb: candidate.blurb,
          stage: "potential",
          cheapFilterPassed: true,
          cheapFilterReason: result.reason,
        });
        job.leadsFound++;
      }
    } catch (error) {
      console.error(
        `[leads:pipeline] Error filtering candidate ${candidate.name}:`,
        error,
      );
      // Continue with remaining candidates
    }
  }

  job.status = "completed";
  job.completedAt = Date.now();

  // Revalidate the pipeline page so SSR picks up new leads
  revalidatePath("/pipeline");
}
