import { eq, and, asc, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/services/db";
import {
  leads,
  contacts,
  whatsappMessages,
  researchEvidence,
  type WhatsAppMessage,
  type Contact,
} from "@/services/db/schema";
import { draftWhatsAppOutreach } from "@/agents/nodes/whatsappOutreach";
import { generateMeetingLink } from "@/services/calendar/cal";
import { normalizeWhatsAppNumber, sendWhatsApp } from "@/services/whatsapp";
import { logEvent } from "@/lib/memory";
import type { ActionResult } from "./knowledge";

/**
 * Appended to every outbound prospect message. Cold WhatsApp outreach without
 * a visible opt-out is both a WhatsApp Business policy violation and the
 * fastest way to get a sender number blocked, so it's added here at the send
 * boundary rather than left to the model's discretion.
 */
const OPT_OUT_LINE = "Reply STOP and I won't message again.";

/** Inbound bodies that mean "stop" — matched case-insensitively, whole-body. */
const OPT_OUT_KEYWORDS = new Set(["stop", "unsubscribe", "cancel", "quit", "end"]);

/**
 * Drafts a prospect-facing WhatsApp message for a qualified lead and persists
 * it unsent (sentAt: null), so the UI shows the same review-and-send step the
 * email channel has. Nothing goes to a real prospect number without a human
 * clicking approve.
 *
 * Requires the target contact to already have a whatsappNumber — enrichment
 * almost never returns mobile numbers, so in practice it's set from the lead
 * UI via setContactWhatsAppNumber first.
 */
export async function draftWhatsAppForLead(input: {
  leadId: string;
  contactId?: string;
}): Promise<ActionResult<{ message: WhatsAppMessage; contact: Contact }>> {
  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (!lead) return { ok: false, error: "Lead not found" };
    if (!lead.matchedServiceId) {
      return { ok: false, error: "Lead has no matched service yet — run service matching first" };
    }
    if (lead.stage === "do_not_contact") {
      return { ok: false, error: "This lead opted out — no further outreach allowed" };
    }

    // Prefer an explicitly chosen contact; otherwise the highest-ranked one
    // that actually has a number, since a draft to a numberless contact could
    // never be sent.
    const candidates = await db
      .select()
      .from(contacts)
      .where(
        input.contactId
          ? and(eq(contacts.leadId, lead.id), eq(contacts.id, input.contactId))
          : and(eq(contacts.leadId, lead.id), isNotNull(contacts.whatsappNumber)),
      )
      .orderBy(asc(contacts.relevanceRank));

    const targetContact = candidates[0];
    if (!targetContact) {
      return {
        ok: false,
        error:
          "No contact with a WhatsApp number for this lead — add one on a decision-maker first",
      };
    }
    if (!targetContact.whatsappNumber) {
      return { ok: false, error: "That contact has no WhatsApp number saved" };
    }

    const evidence = await db
      .select()
      .from(researchEvidence)
      .where(eq(researchEvidence.leadId, lead.id));

    const draft = await draftWhatsAppOutreach({
      companyId: lead.companyId,
      lead,
      matchedService: {
        serviceName: lead.matchedServiceId,
        rationale: lead.matchedServiceRationale ?? "",
      },
      contact: targetContact,
      evidence,
    });

    const meetingLink = await generateMeetingLink({
      leadId: lead.id,
      contactId: targetContact.id,
    });

    const body = `${draft.body}\n\n${meetingLink}\n\n${OPT_OUT_LINE}`;

    const existing = await db
      .select({ id: whatsappMessages.id })
      .from(whatsappMessages)
      .where(eq(whatsappMessages.leadId, lead.id));

    const [row] = await db
      .insert(whatsappMessages)
      .values({
        leadId: lead.id,
        contactId: targetContact.id,
        sequenceNumber: existing.length + 1,
        body,
        toNumber: targetContact.whatsappNumber,
        evidenceChunkIds: {
          citedIds: draft.citedIds,
          flaggedForReview: draft.flaggedForReview,
          invalidClaims: draft.invalidClaims,
        },
        meetingLink,
      })
      .returning();

    return { ok: true, message: row, contact: targetContact };
  } catch (error) {
    console.error("[module:draftWhatsAppForLead]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Sends an already-drafted WhatsApp message (the human "approve" step) and
 * moves the lead to 'contacted'. Degrades to a logged send when Twilio isn't
 * configured, matching the email channel so the pipeline completes end-to-end
 * in demo mode.
 */
export async function approveAndSendWhatsApp(input: {
  leadId: string;
  messageId: string;
}): Promise<ActionResult<{ mode: "sent" | "logged" }>> {
  try {
    const [message] = await db
      .select()
      .from(whatsappMessages)
      .where(
        and(
          eq(whatsappMessages.id, input.messageId),
          eq(whatsappMessages.leadId, input.leadId),
        ),
      )
      .limit(1);
    if (!message) return { ok: false, error: "Draft not found" };
    if (message.sentAt) return { ok: false, error: "This message was already sent" };

    const [lead] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (lead?.stage === "do_not_contact") {
      return { ok: false, error: "This lead opted out — no further outreach allowed" };
    }

    const result = await sendWhatsApp({ to: message.toNumber, body: message.body });
    if (!result.ok) {
      return { ok: false, error: result.error ?? "Send failed" };
    }

    const now = new Date();
    await db
      .update(whatsappMessages)
      .set({ sentAt: now, providerSid: result.sid ?? null })
      .where(eq(whatsappMessages.id, message.id));

    await db
      .update(leads)
      .set({ stage: "contacted", updatedAt: now })
      .where(eq(leads.id, input.leadId));

    await logEvent(input.leadId, "whatsapp_sent", {
      sequenceNumber: message.sequenceNumber,
      contactId: message.contactId,
      toNumber: message.toNumber,
      mode: result.mode,
    });

    return { ok: true, mode: result.mode };
  } catch (error) {
    console.error("[module:approveAndSendWhatsApp]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

const numberSchema = z.object({
  contactId: z.string().uuid(),
  whatsappNumber: z.string().trim().min(1, "A WhatsApp number is required"),
});

/**
 * Saves a WhatsApp number on a contact, normalized to the same `whatsapp:+E164`
 * form inbound webhooks arrive in — that equality is what lets the webhook
 * resolve an inbound message back to a lead with a plain column lookup.
 */
export async function setContactWhatsAppNumber(
  input: z.input<typeof numberSchema>,
): Promise<ActionResult<{ contact: Contact }>> {
  try {
    const parsed = numberSchema.parse(input);
    const normalized = normalizeWhatsAppNumber(parsed.whatsappNumber);
    if (!normalized) {
      return {
        ok: false,
        error: "That doesn't look like a phone number — use international format, e.g. +15551234567",
      };
    }

    const [contact] = await db
      .update(contacts)
      .set({ whatsappNumber: normalized })
      .where(eq(contacts.id, parsed.contactId))
      .returning();
    if (!contact) return { ok: false, error: "Contact not found" };

    return { ok: true, contact };
  } catch (error) {
    console.error("[module:setContactWhatsAppNumber]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type WhatsAppMessageWithContact = WhatsAppMessage & {
  contactName: string | null;
  contactRole: string | null;
};

export async function getWhatsAppMessagesForLead(
  leadId: string,
): Promise<WhatsAppMessageWithContact[]> {
  const rows = await db
    .select({
      message: whatsappMessages,
      contactName: contacts.fullName,
      contactRole: contacts.role,
    })
    .from(whatsappMessages)
    .leftJoin(contacts, eq(whatsappMessages.contactId, contacts.id))
    .where(eq(whatsappMessages.leadId, leadId))
    .orderBy(asc(whatsappMessages.sequenceNumber));

  return rows.map((r) => ({
    ...r.message,
    contactName: r.contactName,
    contactRole: r.contactRole,
  }));
}

/**
 * Resolves an inbound sender number back to the lead it belongs to. Returns
 * null rather than throwing when unknown — an inbound message from a stranger
 * is an ordinary event on a public webhook, not an error.
 */
export async function findLeadIdByWhatsAppNumber(from: string): Promise<string | null> {
  const normalized = normalizeWhatsAppNumber(from);
  if (!normalized) return null;

  const [contact] = await db
    .select({ leadId: contacts.leadId })
    .from(contacts)
    .where(eq(contacts.whatsappNumber, normalized))
    .limit(1);

  return contact?.leadId ?? null;
}

/** True when an inbound body is an opt-out keyword and nothing else. */
export function isOptOutMessage(rawText: string): boolean {
  const normalized = rawText.trim().toLowerCase().replace(/[.!]+$/, "");
  return OPT_OUT_KEYWORDS.has(normalized);
}

/**
 * Honors a STOP reply immediately: moves the lead to 'do_not_contact' so both
 * the follow-up cron and the outreach modules refuse to message it again.
 */
export async function markLeadOptedOut(leadId: string): Promise<void> {
  await db
    .update(leads)
    .set({ stage: "do_not_contact", updatedAt: new Date() })
    .where(eq(leads.id, leadId));

  await logEvent(leadId, "opted_out", { channel: "whatsapp" });
}
