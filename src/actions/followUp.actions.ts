"use server";

import { eq, asc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/services/db";
import {
  leads,
  contacts,
  outreachEmails,
  responses,
  researchEvidence,
  type Lead,
  type OutreachEmail,
} from "@/services/db/schema";
import { draftFollowUp } from "@/agents/nodes/followUp.node";
import { generateMeetingLink } from "@/services/calendar/cal";
import { sendEmail } from "@/services/email/resend";
import { buildReplyToAddress } from "@/lib/reply-routing";
import { logEvent } from "@/lib/memory";
import type { ActionResult } from "./knowledge.actions";

/** The real wait — kept correct and intact regardless of the dev bypass trigger. */
const FOLLOW_UP_WAIT_MS = 3 * 24 * 60 * 60 * 1000;

type Eligibility =
  | { eligible: true; firstSentEmail: OutreachEmail }
  | { eligible: false; reason: string };

/**
 * A lead qualifies for a follow-up when: it's 'contacted', its first email
 * actually sent, no second email has gone out yet, and no reply has been
 * logged. Age (3 days since send) is enforced separately so the same
 * eligibility check backs both the real sweep and the dev bypass trigger —
 * they must never diverge on anything except the age gate.
 */
async function checkEligibility(
  lead: Lead,
  opts: { ignoreAgeGate?: boolean } = {},
): Promise<Eligibility> {
  if (lead.stage !== "contacted") {
    return { eligible: false, reason: `Lead is in stage '${lead.stage}', not 'contacted'` };
  }

  const emails = await db
    .select()
    .from(outreachEmails)
    .where(eq(outreachEmails.leadId, lead.id))
    .orderBy(asc(outreachEmails.sequenceNumber));

  const firstSentEmail = emails.find((e) => e.sequenceNumber === 1 && e.sentAt);
  if (!firstSentEmail || !firstSentEmail.sentAt) {
    return { eligible: false, reason: "No initial email has been sent yet" };
  }

  if (emails.some((e) => e.sequenceNumber === 2)) {
    return { eligible: false, reason: "A follow-up has already been sent" };
  }

  const [reply] = await db
    .select({ id: responses.id })
    .from(responses)
    .where(eq(responses.leadId, lead.id))
    .limit(1);
  if (reply) {
    return { eligible: false, reason: "Lead has already replied" };
  }

  if (!opts.ignoreAgeGate) {
    const age = Date.now() - firstSentEmail.sentAt.getTime();
    if (age < FOLLOW_UP_WAIT_MS) {
      return { eligible: false, reason: "Initial email is under 3 days old" };
    }
  }

  return { eligible: true, firstSentEmail };
}

/** Real sweep query: 'contacted' leads whose first email is 3+ days old, unanswered. */
export async function getFollowUpEligibleLeads(): Promise<Lead[]> {
  const contactedLeads = await db.select().from(leads).where(eq(leads.stage, "contacted"));

  const eligible: Lead[] = [];
  for (const lead of contactedLeads) {
    const result = await checkEligibility(lead);
    if (result.eligible) eligible.push(lead);
  }
  return eligible;
}

/**
 * Drafts and sends the follow-up (email #2) for one lead. Follow-ups are
 * autonomous by design (no human-approval step, unlike the initial send) —
 * this is what both the Inngest sweep and the dev bypass trigger call.
 */
async function sendFollowUpForLead(
  lead: Lead,
  firstSentEmail: OutreachEmail,
): Promise<ActionResult<{ emailId: string; mode: "sent" | "logged" }>> {
  if (!lead.matchedServiceId) {
    return { ok: false, error: "Lead has no matched service" };
  }

  const [topContact] = await db
    .select()
    .from(contacts)
    .where(eq(contacts.id, firstSentEmail.contactId))
    .limit(1);
  if (!topContact?.email) {
    return { ok: false, error: "No contact email on file for the initial send" };
  }

  const evidence = await db
    .select()
    .from(researchEvidence)
    .where(eq(researchEvidence.leadId, lead.id));

  const draft = await draftFollowUp({
    companyId: lead.companyId,
    lead,
    matchedService: {
      serviceName: lead.matchedServiceId,
      rationale: lead.matchedServiceRationale ?? "",
    },
    contact: topContact,
    evidence,
    previousEmail: { subject: firstSentEmail.subject, body: firstSentEmail.body },
  });

  const meetingLink = await generateMeetingLink({ leadId: lead.id, contactId: topContact.id });
  const body = `${draft.body}\n\nBook a quick call: ${meetingLink}`;

  const sendResult = await sendEmail({
    to: topContact.email,
    subject: draft.subject,
    html: body.replace(/\n/g, "<br/>"),
    text: body,
    replyTo: buildReplyToAddress(lead.id),
  });

  if (!sendResult.ok) {
    return { ok: false, error: sendResult.error ?? "Send failed" };
  }

  const [row] = await db
    .insert(outreachEmails)
    .values({
      leadId: lead.id,
      contactId: topContact.id,
      sequenceNumber: 2,
      subject: draft.subject,
      body,
      evidenceChunkIds: {
        citedIds: draft.citedIds,
        flaggedForReview: draft.flaggedForReview,
        invalidClaims: draft.invalidClaims,
      },
      meetingLink,
      sentAt: new Date(),
    })
    .returning();

  await logEvent(lead.id, "email_sent", {
    sequenceNumber: 2,
    subject: draft.subject,
    contactId: topContact.id,
    mode: sendResult.mode,
  });

  revalidatePath(`/leads/${lead.id}`);
  revalidatePath("/pipeline");

  return { ok: true, emailId: row.id, mode: sendResult.mode };
}

/** Runs the full sweep — called by the Inngest scheduled function. */
export async function runFollowUpSweep(): Promise<{ processed: number; sent: number; failed: number }> {
  const eligible = await getFollowUpEligibleLeads();
  let sent = 0;
  let failed = 0;

  for (const lead of eligible) {
    try {
      const check = await checkEligibility(lead);
      if (!check.eligible) continue; // re-check in case state changed mid-sweep
      const result = await sendFollowUpForLead(lead, check.firstSentEmail);
      if (result.ok) sent++;
      else failed++;
    } catch (error) {
      console.error(`[followUp:sweep] Failed for lead ${lead.id}:`, error);
      failed++;
    }
  }

  return { processed: eligible.length, sent, failed };
}

/**
 * Dev-only trigger: sends the follow-up right now for a specific lead,
 * bypassing the 3-day age gate but enforcing every other eligibility rule.
 * The real cron/Inngest sweep (runFollowUpSweep) is untouched by this —
 * this exists purely so the flow is demoable without waiting three days.
 */
export async function forceFollowUpNow(input: {
  leadId: string;
}): Promise<ActionResult<{ emailId: string; mode: "sent" | "logged" }>> {
  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (!lead) return { ok: false, error: "Lead not found" };

    const check = await checkEligibility(lead, { ignoreAgeGate: true });
    if (!check.eligible) return { ok: false, error: check.reason };

    return await sendFollowUpForLead(lead, check.firstSentEmail);
  } catch (error) {
    console.error("[action:forceFollowUpNow]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
