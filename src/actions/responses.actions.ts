"use server";

import { eq, desc, and, isNotNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/services/db";
import {
  leads,
  responses,
  outreachEmails,
  type ResponseCategory,
  type PipelineStage,
  type LeadResponse,
} from "@/services/db/schema";
import { classifyResponse } from "@/agents/nodes/responseClassify.node";
import { logEvent } from "@/lib/memory";
import type { ActionResult } from "./knowledge.actions";

/**
 * Per the phase spec's mapping — categories absent here stay 'contacted' and
 * are flagged for review (see needsAdminReview in lib/response-categories.ts,
 * which mirrors this same set for client-side display — this file is
 * "use server" and can only export async functions, so that helper can't
 * live here).
 */
const STAGE_MAP: Partial<Record<ResponseCategory, PipelineStage>> = {
  positive_interested: "interested",
  meeting_requested: "interested",
  not_interested: "not_interested",
};

const inputSchema = z.object({
  leadId: z.string().uuid(),
  rawText: z.string().trim().min(1, "Reply text is required").max(5000),
  channel: z.enum(["email", "whatsapp"]).default("email"),
  outreachEmailId: z.string().uuid().optional(),
});

/**
 * Classifies an inbound reply and applies the pipeline-stage mapping. Used by
 * both the real inbound webhook and the "Simulate Reply" dev tool — the two
 * are meant to converge on this single code path, not diverge.
 */
export async function ingestInboundResponse(
  input: z.input<typeof inputSchema>,
): Promise<ActionResult<{ category: ResponseCategory; nextAction: string; response: LeadResponse }>> {
  try {
    const parsed = inputSchema.parse(input);

    const [lead] = await db.select().from(leads).where(eq(leads.id, parsed.leadId)).limit(1);
    if (!lead) return { ok: false, error: "Lead not found" };

    // Link to the most recently sent email for this lead if not given explicitly —
    // real inbound threading is out of scope; this is the reasonable default.
    let outreachEmailId = parsed.outreachEmailId ?? null;
    if (!outreachEmailId) {
      const [lastSent] = await db
        .select({ id: outreachEmails.id })
        .from(outreachEmails)
        .where(and(eq(outreachEmails.leadId, lead.id), isNotNull(outreachEmails.sentAt)))
        .orderBy(desc(outreachEmails.sequenceNumber))
        .limit(1);
      outreachEmailId = lastSent?.id ?? null;
    }

    const classification = await classifyResponse({
      rawText: parsed.rawText,
      prospectName: lead.prospectName,
      matchedService: lead.matchedServiceId,
    });

    const [response] = await db
      .insert(responses)
      .values({
        leadId: lead.id,
        outreachEmailId,
        channel: parsed.channel,
        rawText: parsed.rawText,
        category: classification.category,
        nextAction: classification.nextAction,
      })
      .returning();

    const mappedStage = STAGE_MAP[classification.category];
    if (mappedStage) {
      await db
        .update(leads)
        .set({ stage: mappedStage, updatedAt: new Date() })
        .where(eq(leads.id, lead.id));
    }

    await logEvent(lead.id, "reply", {
      category: classification.category,
      nextAction: classification.nextAction,
      channel: parsed.channel,
      stageChangedTo: mappedStage ?? null,
    });

    revalidatePath(`/leads/${lead.id}`);
    revalidatePath("/pipeline");

    return { ok: true, category: classification.category, nextAction: classification.nextAction, response };
  } catch (error) {
    console.error("[action:ingestInboundResponse]", error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function getResponsesForLead(leadId: string): Promise<LeadResponse[]> {
  return db
    .select()
    .from(responses)
    .where(eq(responses.leadId, leadId))
    .orderBy(desc(responses.receivedAt));
}
