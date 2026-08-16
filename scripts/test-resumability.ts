/**
 * Verifies short-term-memory resumability: simulates an interrupted
 * qualification run by saving a snapshot after the "research" step and then
 * — in what stands in for a fresh process/invocation — loading it back and
 * confirming the recovered state is enough to continue without redoing
 * research, before finally confirming the snapshot is cleared once the run
 * reaches a terminal state.
 *
 * Run via `pnpm test:resumability`, not a bare `tsx scripts/...` — see the
 * comment at the top of scripts/smoke-test.ts for why the npm script's
 * `--env-file=.env.local` flag is load-bearing here, not just this file's
 * own dotenv.config() call.
 *
 *   pnpm test:resumability
 */

import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../src/services/db";
import { companies, icps, leads, researchEvidence, shortTermMemory } from "../src/services/db/schema";
import { deepResearch } from "../src/agents/nodes/deepResearch.node";
import { qualifyLead } from "../src/agents/nodes/qualification.node";
import { saveSnapshot, loadSnapshot, clearSnapshot } from "../src/lib/short-term-memory";

/**
 * Postgres jsonb canonicalizes stored objects (alphabetizes keys, drops
 * insertion order) — a raw JSON.stringify comparison of pre- and post-
 * round-trip data will spuriously fail even when the content is identical.
 * This sorts keys recursively before stringifying so the comparison reflects
 * actual data equality, not incidental key ordering.
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonicalize(v)]),
    );
  }
  return value;
}

let failures = 0;
function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}${detail ? `\n        ${detail}` : ""}`);
  }
}

async function main() {
  console.log("Setting up throwaway company/ICP/lead for the resumability test…");

  const [company] = await db
    .insert(companies)
    .values({
      name: "Resumability Test Co (safe to delete)",
      pineconeNamespace: `resumability-test-${randomUUID()}`,
      ingestStatus: "ready",
    })
    .returning();

  const [icp] = await db
    .insert(icps)
    .values({ companyId: company.id, industry: "Logistics", location: "Pakistan" })
    .returning();

  const [lead] = await db
    .insert(leads)
    .values({
      companyId: company.id,
      icpId: icp.id,
      prospectName: "Resumability Test Prospect",
      industry: "Logistics",
      blurb:
        "This company is struggling with manual dispatch coordination and slow response times.",
      stage: "researching",
    })
    .returning();

  const graphRunId = `test-run-${randomUUID()}`;

  try {
    // --- Step 1: run "research", then snapshot — this is the last thing that
    // completes before we simulate the process dying. ---------------------
    console.log("\n-- Step 1: research + snapshot (simulating work before an interruption) --");
    const evidence = await deepResearch(lead);
    check("research produced at least one evidence item", evidence.length > 0);

    await saveSnapshot(lead.id, graphRunId, { step: "research", evidence });
    console.log(`  Saved snapshot after 'research' (run ${graphRunId})`);

    // --- Step 2: simulate a fresh invocation picking the lead back up ------
    console.log("\n-- Step 2: simulated new process loads the snapshot --");
    const recovered = await loadSnapshot(lead.id);
    check("a snapshot exists for the interrupted lead", recovered !== null);
    check("recovered snapshot is at the 'research' step", recovered?.state.step === "research");
    check(
      "recovered evidence matches what was persisted (proves no re-fetch needed)",
      JSON.stringify(canonicalize(recovered?.state.evidence)) === JSON.stringify(canonicalize(evidence)),
    );

    // --- Step 3: resume from the recovered state, continue to qualification -
    console.log("\n-- Step 3: resume using recovered evidence, continue the run --");
    const resumedEvidence = recovered!.state.evidence!;
    const qualification = await qualifyLead({
      icp,
      lead,
      evidence: resumedEvidence,
      companyId: company.id,
    });
    check("qualification produced a score", typeof qualification.score === "number");

    await saveSnapshot(lead.id, graphRunId, {
      step: "qualification",
      evidence: resumedEvidence,
      qualification,
    });

    const afterQualification = await loadSnapshot(lead.id);
    check(
      "snapshot advanced to 'qualification' step",
      afterQualification?.state.step === "qualification",
    );
    check(
      "snapshot carries the qualification result",
      afterQualification?.state.qualification?.score === qualification.score,
    );

    // --- Step 4: reach a terminal state, snapshot should be cleared --------
    console.log("\n-- Step 4: terminal state clears the snapshot --");
    await clearSnapshot(lead.id);
    const afterClear = await loadSnapshot(lead.id);
    check("snapshot is gone after clearSnapshot", afterClear === null);

    const rawRows = await db
      .select()
      .from(shortTermMemory)
      .where(eq(shortTermMemory.leadId, lead.id));
    check("no short_term_memory rows remain for this lead", rawRows.length === 0);
  } finally {
    console.log("\nCleaning up test data…");
    await db.delete(researchEvidence).where(eq(researchEvidence.leadId, lead.id));
    await db.delete(shortTermMemory).where(eq(shortTermMemory.leadId, lead.id));
    await db.delete(leads).where(eq(leads.id, lead.id));
    await db.delete(icps).where(eq(icps.id, icp.id));
    await db.delete(companies).where(eq(companies.id, company.id));
  }

  console.log(`\n${"=".repeat(72)}`);
  if (failures === 0) {
    console.log("ALL CHECKS PASSED — resumability confirmed");
  } else {
    console.log(`${failures} CHECK(S) FAILED`);
    process.exit(1);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => process.exit(failures === 0 ? 0 : 1));
