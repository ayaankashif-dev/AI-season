import { eq, and, asc } from "drizzle-orm";
import { db } from "@/services/db";
import {
  leads,
  contacts,
  outreachEmails,
  researchEvidence,
  type OutreachEmail,
  type Contact,
} from "@/services/db/schema";
import { draftOutreach } from "@/agents/nodes/outreach";
import { generateMeetingLink } from "@/services/calendar/cal";
import { sendEmail } from "@/services/email/resend";
import { buildReplyToAddress } from "@/lib/reply-routing";
import { logEvent } from "@/lib/memory";
import type { ActionResult } from "./knowledge";

/**
 * Drafts a personalized outreach email for a qualified lead's top-ranked
 * contact and persists it unsent (sentAt: null) so the UI can show a
 * review-and-send step before anything actually goes out.
 */
export async function draftOutreachForLead(input: {
  leadId: string;
}): Promise<ActionResult<{ email: OutreachEmail; contact: Contact }>> {
  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (!lead) return { ok: false, error: "Lead not found" };
    if (!lead.matchedServiceId) {
      return { ok: false, error: "Lead has no matched service yet — run service matching first" };
    }

    const [topContact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.leadId, lead.id))
      .orderBy(asc(contacts.relevanceRank))
      .limit(1);
    if (!topContact) {
      return { ok: false, error: "No decision-maker contact found for this lead" };
    }

    const evidence = await db
      .select()
      .from(researchEvidence)
      .where(eq(researchEvidence.leadId, lead.id));

    const draft = await draftOutreach({
      companyId: lead.companyId,
      lead,
      matchedService: {
        serviceName: lead.matchedServiceId,
        rationale: lead.matchedServiceRationale ?? "",
      },
      contact: topContact,
      evidence,
    });

    const meetingLink = await generateMeetingLink({
      leadId: lead.id,
      contactId: topContact.id,
    });

    const body = `${draft.body}\n\nBook a quick call: ${meetingLink}`;

    const existing = await db
      .select({ sequenceNumber: outreachEmails.sequenceNumber })
      .from(outreachEmails)
      .where(eq(outreachEmails.leadId, lead.id));
    const sequenceNumber = existing.length + 1;

    const [row] = await db
      .insert(outreachEmails)
      .values({
        leadId: lead.id,
        contactId: topContact.id,
        sequenceNumber,
        subject: draft.subject,
        body,
        evidenceChunkIds: {
          citedIds: draft.citedIds,
          flaggedForReview: draft.flaggedForReview,
          invalidClaims: draft.invalidClaims,
        },
        meetingLink,
      })
      .returning();

    return { ok: true, email: row, contact: topContact };
  } catch (error) {
    console.error("[module:draftOutreachForLead]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Sends an already-drafted email (the human "approve" step), persists the
 * send, and moves the lead to 'contacted'. Sending degrades gracefully to a
 * logged send when no RESEND_API_KEY is configured, so the pipeline still
 * completes end-to-end in demo mode.
 */
export async function approveAndSendOutreach(input: {
  leadId: string;
  emailId: string;
}): Promise<ActionResult<{ mode: "sent" | "logged" }>> {
  try {
    const [email] = await db
      .select()
      .from(outreachEmails)
      .where(
        and(eq(outreachEmails.id, input.emailId), eq(outreachEmails.leadId, input.leadId)),
      )
      .limit(1);
    if (!email) return { ok: false, error: "Draft not found" };
    if (email.sentAt) return { ok: false, error: "This email was already sent" };

    // An opt-out is channel-wide, not per-channel — a prospect who replied
    // STOP on WhatsApp must not then receive email.
    const [lead] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (lead?.stage === "do_not_contact") {
      return { ok: false, error: "This lead opted out — no further outreach allowed" };
    }

    const [contact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, email.contactId))
      .limit(1);
    if (!contact?.email) {
      return { ok: false, error: "This contact has no email address to send to" };
    }

    const result = await sendEmail({
      to: contact.email,
      subject: email.subject,
      html: email.body.replace(/\n/g, "<br/>"),
      text: email.body,
      replyTo: buildReplyToAddress(input.leadId),
    });

    if (!result.ok) {
      return { ok: false, error: result.error ?? "Send failed" };
    }

    const now = new Date();
    await db
      .update(outreachEmails)
      .set({ sentAt: now })
      .where(eq(outreachEmails.id, email.id));

    await db
      .update(leads)
      .set({ stage: "contacted", updatedAt: now })
      .where(eq(leads.id, input.leadId));

    await logEvent(input.leadId, "email_sent", {
      sequenceNumber: email.sequenceNumber,
      subject: email.subject,
      contactId: email.contactId,
      mode: result.mode,
    });


    return { ok: true, mode: result.mode };
  } catch (error) {
    console.error("[module:approveAndSendOutreach]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type OutreachEmailWithContact = OutreachEmail & {
  contactName: string | null;
  contactRole: string | null;
  contactEmail: string | null;
  contactSource: string | null;
};

export async function getOutreachEmailsForLead(
  leadId: string,
): Promise<OutreachEmailWithContact[]> {
  const rows = await db
    .select({
      email: outreachEmails,
      contactName: contacts.fullName,
      contactRole: contacts.role,
      contactEmail: contacts.email,
      contactSource: contacts.source,
    })
    .from(outreachEmails)
    .leftJoin(contacts, eq(outreachEmails.contactId, contacts.id))
    .where(eq(outreachEmails.leadId, leadId))
    .orderBy(asc(outreachEmails.sequenceNumber));

  return rows.map((r) => ({
    ...r.email,
    contactName: r.contactName,
    contactRole: r.contactRole,
    contactEmail: r.contactEmail,
    contactSource: r.contactSource,
  }));
}
