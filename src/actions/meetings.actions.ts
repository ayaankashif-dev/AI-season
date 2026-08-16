"use server";

import { eq, and, isNull, lte, asc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/services/db";
import {
  leads,
  contacts,
  meetings,
  researchEvidence,
  responses,
  type Meeting,
  type Contact,
} from "@/services/db/schema";
import { generateMeetingBriefing } from "@/agents/nodes/meeting.node";
import { generateMeetingLink } from "@/services/calendar/cal";
import { notifyAdmin } from "@/services/notify/admin";
import { logEvent } from "@/lib/memory";
import type { ActionResult } from "./knowledge.actions";

const REMINDER_WINDOW_MS = 30 * 60 * 1000;

/**
 * Finalizes a meeting time for an 'interested' lead: creates the meetings
 * record, moves the lead to 'meeting_scheduled', and immediately alerts the
 * admin (WhatsApp, falling back to email — see services/notify/admin.ts).
 */
export async function finalizeMeeting(input: {
  leadId: string;
  scheduledAt: string;
  meetingLink?: string;
}): Promise<ActionResult<{ meetingId: string }>> {
  try {
    const [lead] = await db.select().from(leads).where(eq(leads.id, input.leadId)).limit(1);
    if (!lead) return { ok: false, error: "Lead not found" };

    const scheduledAt = new Date(input.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      return { ok: false, error: "Invalid meeting time" };
    }

    const [topContact] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.leadId, lead.id))
      .orderBy(asc(contacts.relevanceRank))
      .limit(1);

    const meetingLink =
      input.meetingLink ??
      (await generateMeetingLink({ leadId: lead.id, contactId: topContact?.id ?? null }));

    const [meeting] = await db
      .insert(meetings)
      .values({
        leadId: lead.id,
        contactId: topContact?.id ?? null,
        scheduledAt,
        meetingLink,
      })
      .returning();

    await db
      .update(leads)
      .set({ stage: "meeting_scheduled", updatedAt: new Date() })
      .where(eq(leads.id, lead.id));

    const notifyResult = await notifyAdmin({
      subject: `Meeting scheduled: ${lead.prospectName}`,
      message: buildScheduledMessage(lead.prospectName, topContact, scheduledAt, meetingLink),
    });

    if (notifyResult.ok) {
      await db
        .update(meetings)
        .set({ adminNotifiedAt: new Date() })
        .where(eq(meetings.id, meeting.id));
    }

    await logEvent(lead.id, "meeting_scheduled", {
      scheduledAt: scheduledAt.toISOString(),
      meetingLink,
      contactId: topContact?.id ?? null,
      adminNotified: notifyResult.ok,
      channel: notifyResult.channel,
    });

    revalidatePath(`/leads/${lead.id}`);
    revalidatePath("/pipeline");

    return { ok: true, meetingId: meeting.id };
  } catch (error) {
    console.error("[action:finalizeMeeting]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function buildScheduledMessage(
  prospectName: string,
  contact: Contact | undefined,
  scheduledAt: Date,
  meetingLink: string,
): string {
  return `📅 Meeting scheduled — ${prospectName}
With: ${contact?.fullName ?? contact?.role ?? "Unknown contact"}
Time: ${scheduledAt.toLocaleString()}
Link: ${meetingLink}`;
}

/**
 * Sends the pre-meeting briefing reminder for one meeting: synthesizes the
 * briefing from the lead's actual evidence/response history, notifies the
 * admin, and stamps reminderSentAt. Called by both the real 30-minute sweep
 * (which pre-filters eligible meetings) and the dev "force reminder now"
 * trigger (which calls this directly, bypassing the timing/already-sent
 * gate entirely).
 */
export async function sendMeetingReminder(
  meetingId: string,
): Promise<ActionResult<{ sent: boolean; channel: string }>> {
  try {
    const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId)).limit(1);
    if (!meeting) return { ok: false, error: "Meeting not found" };

    const [lead] = await db.select().from(leads).where(eq(leads.id, meeting.leadId)).limit(1);
    if (!lead) return { ok: false, error: "Lead not found" };

    const [contact] = meeting.contactId
      ? await db.select().from(contacts).where(eq(contacts.id, meeting.contactId)).limit(1)
      : [];

    const [evidence, leadResponses] = await Promise.all([
      db.select().from(researchEvidence).where(eq(researchEvidence.leadId, lead.id)),
      db.select().from(responses).where(eq(responses.leadId, lead.id)),
    ]);

    const matchedService = lead.matchedServiceId
      ? { serviceName: lead.matchedServiceId, rationale: lead.matchedServiceRationale ?? "" }
      : null;

    const briefing = await generateMeetingBriefing({
      lead,
      matchedService,
      evidence,
      responses: leadResponses,
    });

    const message = `⏰ Meeting in ~30 min — ${lead.prospectName}
With: ${contact?.fullName ?? contact?.role ?? "Unknown contact"}
Time: ${meeting.scheduledAt.toLocaleString()}

Problem: ${briefing.problem}
Service: ${briefing.service}
Objections: ${briefing.objections}

Discussion points:
${briefing.discussionPoints.map((p) => `- ${p}`).join("\n")}

Join: ${meeting.meetingLink}`;

    const notifyResult = await notifyAdmin({
      subject: `Meeting reminder: ${lead.prospectName}`,
      message,
    });

    await db
      .update(meetings)
      .set({
        reminderSentAt: new Date(),
        briefingProblem: briefing.problem,
        briefingService: briefing.service,
        briefingObjections: briefing.objections,
      })
      .where(eq(meetings.id, meeting.id));

    await logEvent(lead.id, "reminder_sent", {
      channel: notifyResult.channel,
      briefingProblem: briefing.problem,
      briefingService: briefing.service,
    });

    revalidatePath(`/leads/${lead.id}`);

    return { ok: true, sent: notifyResult.ok, channel: notifyResult.channel };
  } catch (error) {
    console.error("[action:sendMeetingReminder]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Real sweep: meetings starting within 30 minutes with no reminder sent yet. */
export async function runMeetingReminderSweep(): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  const cutoff = new Date(Date.now() + REMINDER_WINDOW_MS);

  const due = await db
    .select({ id: meetings.id })
    .from(meetings)
    .where(and(isNull(meetings.reminderSentAt), lte(meetings.scheduledAt, cutoff)));

  let sent = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      const result = await sendMeetingReminder(id);
      if (result.ok && result.sent) sent++;
      else failed++;
    } catch (error) {
      console.error(`[meeting:reminder-sweep] Failed for meeting ${id}:`, error);
      failed++;
    }
  }

  return { processed: due.length, sent, failed };
}

/** Dev-only trigger: sends the reminder right now, bypassing the 30-min window and reminderSentAt gate. */
export async function forceMeetingReminderNow(input: {
  meetingId: string;
}): Promise<ActionResult<{ sent: boolean; channel: string }>> {
  return sendMeetingReminder(input.meetingId);
}

export async function getMeetingForLead(
  leadId: string,
): Promise<(Meeting & { contactName: string | null; contactRole: string | null }) | null> {
  const [row] = await db
    .select({
      meeting: meetings,
      contactName: contacts.fullName,
      contactRole: contacts.role,
    })
    .from(meetings)
    .leftJoin(contacts, eq(meetings.contactId, contacts.id))
    .where(eq(meetings.leadId, leadId))
    .limit(1);

  if (!row) return null;
  return { ...row.meeting, contactName: row.contactName, contactRole: row.contactRole };
}
