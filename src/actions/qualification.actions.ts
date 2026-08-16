"use server";

import { randomUUID } from "crypto";
import { eq, and, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/services/db";
import { leads, researchEvidence, contacts, icps, type Lead } from "@/services/db/schema";
import { deepResearch } from "@/agents/nodes/deepResearch.node";
import { qualifyLead } from "@/agents/nodes/qualification.node";
import { matchService } from "@/agents/nodes/serviceMatch.node";
import { identifyDecisionMakers } from "@/agents/nodes/decisionMaker.node";
import { getIcp } from "./icp.actions";
import type { ActionResult } from "./knowledge.actions";
import { logEvent } from "@/lib/memory";
import { saveSnapshot, loadSnapshot, clearSnapshot } from "@/lib/short-term-memory";

// ---------------------------------------------------------------------------
// Configurable threshold
// ---------------------------------------------------------------------------

const QUALIFICATION_THRESHOLD = Number(
  process.env.QUALIFICATION_THRESHOLD ?? "60",
);

// ---------------------------------------------------------------------------
// Job tracker (shared with leads.actions.ts pattern)
// ---------------------------------------------------------------------------

export type QualificationJobStatus = {
  id: string;
  status: "running" | "completed" | "failed";
  processed: number;
  total: number;
  qualified: number;
  notQualified: number;
  error?: string;
  startedAt: number;
  completedAt?: number;
};

const qualJobs = new Map<string, QualificationJobStatus>();

/**
 * Start deep research + qualification for all "potential" leads.
 * Returns a jobId immediately — non-blocking.
 */
export async function startQualification(input: {
  companyId: string;
}): Promise<ActionResult<{ jobId: string }>> {
  try {
    // Includes 'researching' leads: that stage only means a prior run got
    // partway through before being interrupted (crash, serverless timeout).
    // Re-including them here — combined with the short-term-memory snapshot
    // loaded per-lead in runQualificationPipeline — is what makes those runs
    // actually resumable rather than permanently stuck.
    const potentialLeads = await db
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.companyId, input.companyId),
          or(eq(leads.stage, "potential"), eq(leads.stage, "researching")),
        ),
      );

    if (potentialLeads.length === 0) {
      return { ok: false, error: "No potential leads to qualify" };
    }

    const jobId = randomUUID();
    const job: QualificationJobStatus = {
      id: jobId,
      status: "running",
      processed: 0,
      total: potentialLeads.length,
      qualified: 0,
      notQualified: 0,
      startedAt: Date.now(),
    };
    qualJobs.set(jobId, job);

    // Fire-and-forget
    runQualificationPipeline(jobId, input.companyId, potentialLeads).catch(
      (err) => {
        console.error("[qualification:pipeline] Unhandled error:", err);
        const j = qualJobs.get(jobId);
        if (j) {
          j.status = "failed";
          j.error = err instanceof Error ? err.message : String(err);
          j.completedAt = Date.now();
        }
      },
    );

    return { ok: true, jobId };
  } catch (error) {
    console.error("[action:startQualification]", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Poll helper. */
export async function getQualificationJobStatus(
  jobId: string,
): Promise<QualificationJobStatus | null> {
  return qualJobs.get(jobId) ?? null;
}

/** Get a single lead with all details. */
export async function getLeadDetail(leadId: string) {
  const [lead] = await db
    .select()
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);

  if (!lead) return null;

  const evidence = await db
    .select()
    .from(researchEvidence)
    .where(eq(researchEvidence.leadId, leadId));

  const leadContacts = await db
    .select()
    .from(contacts)
    .where(eq(contacts.leadId, leadId))
    .orderBy(contacts.relevanceRank);

  // Get the ICP if linked
  let icp = null;
  if (lead.icpId) {
    icp = await getIcp(lead.icpId);
  }

  return { lead, evidence, contacts: leadContacts, icp };
}

// ---------------------------------------------------------------------------
// Background pipeline
// ---------------------------------------------------------------------------

async function runQualificationPipeline(
  jobId: string,
  companyId: string,
  potentialLeads: Lead[],
) {
  const job = qualJobs.get(jobId)!;

  for (const lead of potentialLeads) {
    const graphRunId = `${jobId}:${lead.id}`;

    try {
      // Resume support: a snapshot from a prior, interrupted run for this
      // lead means we can skip steps that already completed instead of
      // redoing (and re-billing) them.
      const resume = await loadSnapshot(lead.id);
      if (resume) {
        console.info(
          `[qualification:pipeline] Resuming lead ${lead.prospectName} from step '${resume.state.step}' (run ${resume.graphRunId})`,
        );
      }

      // 1. Update stage to "researching"
      await db
        .update(leads)
        .set({ stage: "researching", updatedAt: new Date() })
        .where(eq(leads.id, lead.id));

      // 2. Deep research: gather evidence (reuse from snapshot if resuming past this step)
      const evidence = resume?.state.evidence ?? (await deepResearch(lead));
      if (!resume?.state.evidence) {
        await logEvent(lead.id, "research", {
          evidenceCount: evidence.length,
          sourceTypes: evidence.map((e) => e.sourceType),
        });
      }
      await saveSnapshot(lead.id, graphRunId, { step: "research", evidence });

      // 3. Get the ICP for qualification context
      let icp = null;
      if (lead.icpId) {
        const [icpRow] = await db
          .select()
          .from(icps)
          .where(eq(icps.id, lead.icpId))
          .limit(1);
        icp = icpRow ?? null;
      }

      // Build a minimal ICP if none exists
      const qualIcp = icp ?? {
        id: "",
        companyId,
        location: null,
        industry: null,
        companySizeMin: null,
        companySizeMax: null,
        specialTarget: null,
        createdAt: null,
      };

      // 4. Qualify: score + rationale (reuse from snapshot if resuming past this step)
      const qualification =
        resume?.state.qualification ??
        (await qualifyLead({ icp: qualIcp, lead, evidence, companyId }));
      await saveSnapshot(lead.id, graphRunId, { step: "qualification", evidence, qualification });

      // 5. Apply threshold
      const isQualified = qualification.score >= QUALIFICATION_THRESHOLD;

      await db
        .update(leads)
        .set({
          stage: isQualified ? "qualified" : "not_qualified",
          qualificationScore: qualification.score,
          qualificationRationale: qualification.rationale,
          notQualifiedReason: isQualified
            ? null
            : qualification.rationale,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, lead.id));

      if (!resume?.state.qualification) {
        await logEvent(lead.id, "score_update", {
          score: qualification.score,
          qualified: isQualified,
          rationale: qualification.rationale,
        });
      }

      if (isQualified) {
        job.qualified++;

        // 6. Service matching + decision-maker identification. Best-effort:
        // a failure here must not revert the lead out of "qualified" — the
        // score/rationale are already the judged, persisted output.
        try {
          const matched =
            resume?.state.matchedService ?? (await matchService({ companyId, lead, evidence }));
          await saveSnapshot(lead.id, graphRunId, {
            step: "service_match",
            evidence,
            qualification,
            matchedService: matched,
          });

          await db
            .update(leads)
            .set({
              matchedServiceId: matched.serviceName,
              matchedServiceRationale: matched.rationale,
              matchedServiceChunkIds: matched.citedChunkIds,
              updatedAt: new Date(),
            })
            .where(eq(leads.id, lead.id));

          if (!resume?.state.matchedService) {
            await logEvent(lead.id, "service_matched", {
              serviceName: matched.serviceName,
              rationale: matched.rationale,
            });
          }

          const decisionMakers = await identifyDecisionMakers({
            companyId,
            lead,
            matchedService: matched,
          });

          for (const contact of decisionMakers) {
            await db.insert(contacts).values({
              leadId: lead.id,
              fullName: contact.fullName,
              role: contact.role,
              email: contact.email,
              relevanceRank: contact.relevanceRank,
              source: contact.source,
            });
          }

          await logEvent(lead.id, "contacts_found", {
            count: decisionMakers.length,
            roles: decisionMakers.map((c) => c.role),
          });

          await saveSnapshot(lead.id, graphRunId, {
            step: "decision_maker",
            evidence,
            qualification,
            matchedService: matched,
          });
        } catch (error) {
          console.error(
            `[qualification:pipeline] Service match/decision-maker step failed for ${lead.prospectName}:`,
            error,
          );
        }
      } else {
        job.notQualified++;
      }

      // Run reached a terminal state for this lead — the snapshot has served its purpose.
      await clearSnapshot(lead.id);
    } catch (error) {
      // A caught exception here means a step actively failed (bad API
      // response, etc.) while the process stayed alive — that's different
      // from an interrupted run (process killed mid-await, which skips this
      // catch entirely and leaves the lead stuck at 'researching' with its
      // last snapshot intact for the next run to resume from, per the
      // 'researching' re-query in startQualification above). This is a
      // genuine terminal failure, so the snapshot's job is also done here.
      console.error(
        `[qualification:pipeline] Error processing lead ${lead.prospectName}:`,
        error,
      );
      await clearSnapshot(lead.id);
      await db
        .update(leads)
        .set({
          stage: "not_qualified",
          notQualifiedReason: `Research/qualification failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, lead.id));
      job.notQualified++;
    }

    job.processed++;
  }

  job.status = "completed";
  job.completedAt = Date.now();
  revalidatePath("/pipeline");
}
