/**
 * End-to-end smoke test against a REAL database (no mocks) using seeded
 * leads, exercising the full pipeline exactly as a user would trigger it
 * through the UI: PDF upload -> ICP -> discovery -> qualify (research,
 * score, service match, contacts) -> outreach draft + send -> simulate
 * reply -> classify -> finalize meeting -> admin alert -> forced reminder.
 *
 * This runs locally against whatever DATABASE_URL is in .env.local — it
 * proves the pipeline logic and DB writes are correct, but does NOT
 * substitute for testing the actual deployed Vercel URL (serverless cold
 * starts, function timeouts, and env var propagation are deploy-specific
 * risks this script cannot see).
 *
 * QUALIFICATION_THRESHOLD is deliberately lowered for this process only
 * (not touching your real .env.local) so the test deterministically
 * qualifies at least 2 seeded leads regardless of exact heuristic scoring.
 *
 * Run via `pnpm test:smoke`, not a bare `tsx scripts/smoke-test.ts` — the
 * npm script passes `--env-file=.env.local` to tsx, which is what actually
 * makes env vars visible. The `dotenv.config()` call below is a same-effect
 * fallback for direct invocation, but by itself it's NOT sufficient: ES
 * module imports are evaluated before any of this file's own top-level
 * statements run (regardless of where they're textually positioned), so
 * lib/env.ts's eagerly-computed properties (anything but a getter, e.g.
 * PINECONE_API_KEY, GEMINI_API_KEY) get frozen to "" if this file's own
 * dotenv call is the only thing populating process.env — `required()`
 * getters like DATABASE_URL are unaffected since those re-read process.env
 * on every access. `--env-file` sidesteps this entirely by populating
 * process.env before the module graph starts evaluating at all.
 *
 *   pnpm test:smoke
 */

process.env.QUALIFICATION_THRESHOLD = process.env.QUALIFICATION_THRESHOLD ?? "45";

import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq, and, desc, isNull } from "drizzle-orm";
import { db } from "../src/services/db";
import { companies, icps, leads, contacts, outreachEmails, responses, meetings, shortTermMemory } from "../src/services/db/schema";
import { ingestCompanyPdf } from "../src/actions/knowledge.actions";
import { createIcp } from "../src/actions/icp.actions";
import { startLeadDiscovery, getDiscoveryJobStatus, getLeadsForPipeline } from "../src/actions/leads.actions";
import { startQualification, getQualificationJobStatus } from "../src/actions/qualification.actions";
import { draftOutreachForLead, approveAndSendOutreach } from "../src/actions/outreach.actions";
import { ingestInboundResponse } from "../src/actions/responses.actions";
import { finalizeMeeting, forceMeetingReminderNow } from "../src/actions/meetings.actions";
import { forceFollowUpNow } from "../src/actions/followUp.actions";
import { getTimelineForLead } from "../src/actions/memory.actions";

const ROOT = resolve(import.meta.dirname, "..");

let failures = 0;
function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}${detail ? `\n        ${detail}` : ""}`);
  }
}

/**
 * Server Actions call revalidatePath(), which requires a Next.js
 * request-scoped context. Run directly from this standalone script (not
 * through the Next server), that call throws — but by then the actual DB
 * mutation already committed. Each action's own try/catch turns that throw
 * into `{ok:false, error}`, which would look like a real pipeline failure
 * if trusted at face value. This distinguishes that harness artifact from a
 * genuine failure so the script can fall back to reading the real state
 * from the database instead.
 */
const REVALIDATE_ARTIFACT = /static generation store missing/i;
function isRevalidateArtifact(error: string | undefined): boolean {
  return Boolean(error && REVALIDATE_ARTIFACT.test(error));
}

function note(msg: string) {
  console.log(`  ⓘ  ${msg}`);
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function poll<T extends { status: string; error?: string }>(
  fetchStatus: () => Promise<T | null>,
  label: string,
  timeoutMs = 120_000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const status = await fetchStatus();
    if (status && (status.status === "completed" || status.status === "failed")) return status;
    if (Date.now() - start > timeoutMs) throw new Error(`${label} timed out after ${timeoutMs}ms`);
    await sleep(1000);
  }
}

async function main() {
  console.log(`${"=".repeat(72)}\nSTEP 1 — PDF upload (RAG ingestion)\n${"=".repeat(72)}`);

  const companyName = `NexaFlow Smoke Test ${new Date().toISOString()}`;
  const pdfBytes = readFileSync(resolve(ROOT, "fixtures/nexaflow-dossier.pdf"));
  const formData = new FormData();
  formData.set("companyName", companyName);
  formData.set(
    "file",
    new File([new Uint8Array(pdfBytes)], "nexaflow-dossier.pdf", { type: "application/pdf" }),
  );

  const ingestResult = await ingestCompanyPdf(formData);
  let companyId: string;
  if (ingestResult.ok) {
    companyId = ingestResult.result.companyId;
    check("PDF ingestion succeeded", true);
    console.log(`  companyId: ${companyId}, chunks: ${ingestResult.result.chunkCount}`);
  } else if (isRevalidateArtifact(ingestResult.error)) {
    note("revalidatePath harness artifact — recovering companyId from DB");
    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.name, companyName))
      .orderBy(desc(companies.createdAt))
      .limit(1);
    check("PDF ingestion succeeded (verified via DB)", Boolean(company && company.chunkCount > 0));
    if (!company) throw new Error("Cannot continue without a company");
    companyId = company.id;
    console.log(`  companyId: ${companyId}, chunks: ${company.chunkCount}`);
  } else {
    check("PDF ingestion succeeded", false, ingestResult.error);
    throw new Error("Cannot continue without a company");
  }

  console.log(`\n${"=".repeat(72)}\nSTEP 2 — ICP\n${"=".repeat(72)}`);
  // Deliberately broad: the seeded lead dataset (agents/data/seeded-leads.json)
  // spans many industries and geographies by design, and now that cheap-filter
  // runs through a real LLM (not the old always-pass heuristic), a narrow ICP
  // like "Logistics, Pakistan" gets almost everything correctly rejected —
  // that's the model doing its job, not a bug. This ICP is intentionally wide
  // so the smoke test still reliably produces qualifiable leads.
  const icpResult = await createIcp({
    companyId,
    companySizeMin: 10,
    companySizeMax: 500,
    specialTarget:
      "Growing B2B companies with manual, slow, or unscalable outreach/operations processes that could benefit from automation",
  });
  let icpId: string;
  if (icpResult.ok) {
    check("ICP created", true);
    icpId = icpResult.icp.id;
  } else if (isRevalidateArtifact(icpResult.error)) {
    note("revalidatePath harness artifact — recovering icpId from DB");
    const [icp] = await db
      .select()
      .from(icps)
      .where(eq(icps.companyId, companyId))
      .orderBy(desc(icps.createdAt))
      .limit(1);
    check("ICP created (verified via DB)", Boolean(icp));
    if (!icp) throw new Error("Cannot continue without an ICP");
    icpId = icp.id;
  } else {
    check("ICP created", false, icpResult.error);
    throw new Error("Cannot continue without an ICP");
  }

  console.log(`\n${"=".repeat(72)}\nSTEP 3 — Lead discovery (seeded)\n${"=".repeat(72)}`);
  const discoveryStart = await startLeadDiscovery({ icpId });
  check("discovery job started", discoveryStart.ok, !discoveryStart.ok ? discoveryStart.error : undefined);
  if (!discoveryStart.ok) throw new Error("Cannot continue without discovery");

  const discoveryStatus = await poll(
    () => getDiscoveryJobStatus(discoveryStart.jobId),
    "discovery",
  );
  if (discoveryStatus.status === "failed" && isRevalidateArtifact(discoveryStatus.error)) {
    note("revalidatePath harness artifact at the end of the discovery job — verifying via DB instead");
  } else {
    check("discovery completed", discoveryStatus.status === "completed", discoveryStatus.error);
  }
  const potentialLeadsCount = (
    await db.select().from(leads).where(and(eq(leads.companyId, companyId), eq(leads.stage, "potential")))
  ).length;
  check("discovery found at least 2 leads (verified via DB)", potentialLeadsCount >= 2, `found ${potentialLeadsCount}`);

  console.log(`\n${"=".repeat(72)}\nSTEP 4 — Qualification (research, score, service match, contacts)\n${"=".repeat(72)}`);
  const qualStart = await startQualification({ companyId });
  check("qualification job started", qualStart.ok, !qualStart.ok ? qualStart.error : undefined);
  if (!qualStart.ok) throw new Error("Cannot continue without qualification");

  const qualStatus = await poll(
    () => getQualificationJobStatus(qualStart.jobId),
    "qualification",
    180_000,
  );
  if (qualStatus.status === "failed" && isRevalidateArtifact(qualStatus.error)) {
    note("revalidatePath harness artifact at the end of the qualification job — verifying via DB instead");
  } else {
    check("qualification completed", qualStatus.status === "completed", qualStatus.error);
  }

  const qualifiedLeads = await db
    .select()
    .from(leads)
    .where(and(eq(leads.companyId, companyId), eq(leads.stage, "qualified")));
  check("at least 2 leads qualified (verified via DB)", qualifiedLeads.length >= 2, `qualified ${qualifiedLeads.length}`);
  check("qualified leads have a matched service", qualifiedLeads.every((l) => Boolean(l.matchedServiceId)));

  const leadContactCounts = await Promise.all(
    qualifiedLeads.map(async (l) => ({
      lead: l,
      contactCount: (await db.select().from(contacts).where(eq(contacts.leadId, l.id))).length,
    })),
  );
  check(
    "qualified leads have at least 1 decision-maker contact",
    leadContactCounts.every((r) => r.contactCount > 0),
  );

  const leftoverSnapshots = await db.select().from(shortTermMemory);
  check(
    "no leftover short-term-memory snapshots for qualified leads after a clean completion",
    leftoverSnapshots.every((s) => !qualifiedLeads.some((l) => l.id === s.leadId)),
  );

  if (qualifiedLeads.length < 2) throw new Error("Need at least 2 qualified leads to continue");
  const [leadA, leadB] = qualifiedLeads;

  console.log(`\n${"=".repeat(72)}\nSTEP 5 — Outreach: draft + send (lead A: ${leadA.prospectName})\n${"=".repeat(72)}`);
  const emailIdA = await draftAndRecover(leadA.id, "A");

  const sendA = await approveAndSendOutreach({ leadId: leadA.id, emailId: emailIdA });
  if (sendA.ok || isRevalidateArtifact(sendA.error)) {
    check("outreach sent (lead A)", true, sendA.ok ? undefined : "(verified via DB below)");
  } else {
    check("outreach sent (lead A)", false, sendA.error);
  }

  const [leadAAfterSend] = await db.select().from(leads).where(eq(leads.id, leadA.id)).limit(1);
  check("lead A moved to 'contacted'", leadAAfterSend?.stage === "contacted");

  console.log(`\n${"=".repeat(72)}\nSTEP 6 — Outreach: draft + send (lead B: ${leadB.prospectName})\n${"=".repeat(72)}`);
  const emailIdB = await draftAndRecover(leadB.id, "B");
  const sendB = await approveAndSendOutreach({ leadId: leadB.id, emailId: emailIdB });
  if (sendB.ok || isRevalidateArtifact(sendB.error)) {
    check("outreach sent (lead B)", true, sendB.ok ? undefined : "(verified via DB below)");
  } else {
    check("outreach sent (lead B)", false, sendB.error);
  }
  const [leadBAfterSend] = await db.select().from(leads).where(eq(leads.id, leadB.id)).limit(1);
  check("lead B moved to 'contacted'", leadBAfterSend?.stage === "contacted");

  console.log(`\n${"=".repeat(72)}\nSTEP 7 — Simulate reply -> classify (lead A: positive, lead B: not interested)\n${"=".repeat(72)}`);
  const categoryA = await replyAndRecover(
    leadA.id,
    "This looks interesting, can we schedule a call for next week?",
    "A",
  );
  check(
    "reply A classified as meeting_requested or positive_interested",
    categoryA === "meeting_requested" || categoryA === "positive_interested",
    `got '${categoryA}'`,
  );
  const [leadAAfterReply] = await db.select().from(leads).where(eq(leads.id, leadA.id)).limit(1);
  check("lead A moved to 'interested'", leadAAfterReply?.stage === "interested");

  const categoryB = await replyAndRecover(
    leadB.id,
    "Not interested, please remove us from your list.",
    "B",
  );
  check("reply B classified as not_interested", categoryB === "not_interested", `got '${categoryB}'`);
  const [leadBAfterReply] = await db.select().from(leads).where(eq(leads.id, leadB.id)).limit(1);
  check("lead B moved to 'not_interested'", leadBAfterReply?.stage === "not_interested");

  console.log(`\n${"=".repeat(72)}\nSTEP 8 — Finalize meeting (lead A)\n${"=".repeat(72)}`);
  const scheduledAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const meetingResult = await finalizeMeeting({ leadId: leadA.id, scheduledAt });
  let meetingId: string;
  if (meetingResult.ok) {
    check("meeting finalized", true);
    meetingId = meetingResult.meetingId;
  } else if (isRevalidateArtifact(meetingResult.error)) {
    note("revalidatePath harness artifact — recovering meetingId from DB");
    const [meeting] = await db
      .select()
      .from(meetings)
      .where(eq(meetings.leadId, leadA.id))
      .orderBy(desc(meetings.createdAt))
      .limit(1);
    check("meeting finalized (verified via DB)", Boolean(meeting));
    if (!meeting) throw new Error("Cannot continue without a meeting");
    meetingId = meeting.id;
  } else {
    check("meeting finalized", false, meetingResult.error);
    throw new Error("Cannot continue without a meeting");
  }

  const [meetingRow] = await db.select().from(meetings).where(eq(meetings.id, meetingId)).limit(1);
  check("meeting row persisted with a link", Boolean(meetingRow?.meetingLink));
  check("admin was notified (WhatsApp/email/logged)", Boolean(meetingRow?.adminNotifiedAt));

  const [leadAAfterMeeting] = await db.select().from(leads).where(eq(leads.id, leadA.id)).limit(1);
  check("lead A moved to 'meeting_scheduled'", leadAAfterMeeting?.stage === "meeting_scheduled");

  console.log(`\n${"=".repeat(72)}\nSTEP 9 — Forced reminder (bypassing the 30-min window)\n${"=".repeat(72)}`);
  const reminderResult = await forceMeetingReminderNow({ meetingId });
  if (reminderResult.ok || isRevalidateArtifact(reminderResult.error)) {
    check("reminder sent", true, reminderResult.ok ? undefined : "(verified via DB below)");
  } else {
    check("reminder sent", false, reminderResult.error);
  }

  const [meetingAfterReminder] = await db.select().from(meetings).where(eq(meetings.id, meetingId)).limit(1);
  check("reminderSentAt stamped", Boolean(meetingAfterReminder?.reminderSentAt));
  check("briefing problem synthesized", Boolean(meetingAfterReminder?.briefingProblem));
  check("briefing service synthesized", Boolean(meetingAfterReminder?.briefingService));

  console.log(`\n${"=".repeat(72)}\nSTEP 10 — Timeline + pipeline board render from real data\n${"=".repeat(72)}`);
  const timelineA = await getTimelineForLead(leadA.id);
  const eventTypesA = timelineA.map((e) => e.eventType);
  console.log(`  Lead A timeline: ${eventTypesA.join(" -> ")}`);
  for (const expected of [
    "research",
    "score_update",
    "service_matched",
    "contacts_found",
    "email_sent",
    "reply",
    "meeting_scheduled",
    "reminder_sent",
  ]) {
    check(`timeline contains '${expected}'`, eventTypesA.includes(expected));
  }

  const pipelineCards = await getLeadsForPipeline(companyId);
  check(
    "pipeline board query returns both test leads",
    pipelineCards.some((c) => c.id === leadA.id) && pipelineCards.some((c) => c.id === leadB.id),
  );

  if (qualifiedLeads.length >= 3) {
    const leadC = qualifiedLeads[2];
    console.log(
      `\n${"=".repeat(72)}\nSTEP 11 — Follow-up (lead C: ${leadC.prospectName}, no reply, forced past the 3-day wait)\n${"=".repeat(72)}`,
    );
    const emailIdC = await draftAndRecover(leadC.id, "C");
    const sendC = await approveAndSendOutreach({ leadId: leadC.id, emailId: emailIdC });
    if (sendC.ok || isRevalidateArtifact(sendC.error)) {
      check("outreach sent (lead C)", true, sendC.ok ? undefined : "(verified via DB below)");
    } else {
      check("outreach sent (lead C)", false, sendC.error);
    }
    // No reply is simulated for lead C — this is the "silent" lead the
    // follow-up sweep exists for.

    const followUpResult = await forceFollowUpNow({ leadId: leadC.id });
    if (followUpResult.ok || isRevalidateArtifact(followUpResult.error)) {
      check("follow-up sent (dev bypass of the 3-day gate)", true, followUpResult.ok ? undefined : "(verified via DB below)");
    } else {
      check("follow-up sent (dev bypass of the 3-day gate)", false, followUpResult.error);
    }

    const leadCEmails = await db
      .select()
      .from(outreachEmails)
      .where(eq(outreachEmails.leadId, leadC.id))
      .orderBy(desc(outreachEmails.sequenceNumber));
    check("lead C has 2 sent emails (initial + follow-up)", leadCEmails.filter((e) => e.sentAt).length === 2);
    const emailOne = leadCEmails.find((e) => e.sequenceNumber === 1);
    const emailTwo = leadCEmails.find((e) => e.sequenceNumber === 2);
    check(
      "follow-up email body differs from the initial email (not a repeat)",
      Boolean(emailOne && emailTwo && emailOne.body !== emailTwo.body),
    );
    check(
      "follow-up got its own distinct meeting link",
      Boolean(emailOne && emailTwo && emailOne.meetingLink !== emailTwo.meetingLink),
    );
  } else {
    console.log(`\n(Skipping follow-up step — need a 3rd qualified lead, only got ${qualifiedLeads.length})`);
  }

  console.log(`\n${"=".repeat(72)}`);
  console.log(`Demo data left in place for inspection — companyId: ${companyId}`);
  console.log(`  Lead A (meeting_scheduled): /leads/${leadA.id}`);
  console.log(`  Lead B (not_interested):    /leads/${leadB.id}`);
  if (failures === 0) {
    console.log("\nALL CHECKS PASSED — full pipeline verified end-to-end against a live database");
  } else {
    console.log(`\n${failures} CHECK(S) FAILED`);
    process.exitCode = 1;
  }

  // ---------------------------------------------------------------------
  async function draftAndRecover(leadId: string, label: string): Promise<string> {
    const result = await draftOutreachForLead({ leadId });
    if (result.ok) {
      check(`outreach draft created (lead ${label})`, true);
      return result.email.id;
    }
    if (isRevalidateArtifact(result.error)) {
      note(`revalidatePath harness artifact — recovering draft email id from DB (lead ${label})`);
      const [draft] = await db
        .select()
        .from(outreachEmails)
        .where(and(eq(outreachEmails.leadId, leadId), isNull(outreachEmails.sentAt)))
        .orderBy(desc(outreachEmails.createdAt))
        .limit(1);
      check(`outreach draft created (verified via DB, lead ${label})`, Boolean(draft));
      if (!draft) throw new Error(`Cannot continue without a draft for lead ${label}`);
      return draft.id;
    }
    check(`outreach draft created (lead ${label})`, false, result.error);
    throw new Error(`Cannot continue without a draft for lead ${label}`);
  }

  async function replyAndRecover(leadId: string, rawText: string, label: string): Promise<string | null> {
    const result = await ingestInboundResponse({ leadId, rawText, channel: "email" });
    if (result.ok) {
      check(`reply ${label} classified`, true);
      return result.category;
    }
    if (isRevalidateArtifact(result.error)) {
      note(`revalidatePath harness artifact — recovering classification from DB (lead ${label})`);
      const [response] = await db
        .select()
        .from(responses)
        .where(eq(responses.leadId, leadId))
        .orderBy(desc(responses.receivedAt))
        .limit(1);
      check(`reply ${label} classified (verified via DB)`, Boolean(response));
      return response?.category ?? null;
    }
    check(`reply ${label} classified`, false, result.error);
    return null;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit(process.exitCode ?? 0));
