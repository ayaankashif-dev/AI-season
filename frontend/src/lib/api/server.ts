import "server-only";

import { apiGet, apiGetOrNull } from "@/lib/api-client";
import type {
  Company,
  Icp,
  LeadDetail,
  LeadResponse,
  MeetingWithContact,
  MemoryEvent,
  OutreachEmailWithContact,
  WhatsAppMessageWithContact,
} from "@/lib/types";
import type { KanbanCard } from "@/components/pipeline/KanbanBoard";

/**
 * Reads used by React Server Components. These are the direct replacements
 * for what used to be Server Action imports — same names, same return shapes,
 * except they now cross an HTTP boundary to the Railway backend (so every
 * `Date` is an ISO string, see lib/types.ts).
 */

export function getActiveCompany(): Promise<Company | null> {
  return apiGetOrNull<Company>("api/knowledge/active-company");
}

export function getIcps(companyId: string): Promise<Icp[]> {
  return apiGet<Icp[]>(`api/icps?companyId=${encodeURIComponent(companyId)}`);
}

export function getLeadDetail(leadId: string): Promise<LeadDetail | null> {
  return apiGetOrNull<LeadDetail>(`api/leads/${encodeURIComponent(leadId)}`);
}

/** Cards for the Kanban board, with the active company resolved server-side. */
export function getPipelineCards(): Promise<KanbanCard[]> {
  return apiGet<KanbanCard[]>("api/leads/pipeline-cards");
}

export function getOutreachEmailsForLead(
  leadId: string,
): Promise<OutreachEmailWithContact[]> {
  return apiGet<OutreachEmailWithContact[]>(
    `api/outreach/lead/${encodeURIComponent(leadId)}`,
  );
}

export function getWhatsAppMessagesForLead(
  leadId: string,
): Promise<WhatsAppMessageWithContact[]> {
  return apiGet<WhatsAppMessageWithContact[]>(
    `api/whatsapp/lead/${encodeURIComponent(leadId)}`,
  );
}

export function getResponsesForLead(leadId: string): Promise<LeadResponse[]> {
  return apiGet<LeadResponse[]>(`api/responses/lead/${encodeURIComponent(leadId)}`);
}

export function getMeetingForLead(
  leadId: string,
): Promise<MeetingWithContact | null> {
  return apiGetOrNull<MeetingWithContact>(
    `api/meetings/lead/${encodeURIComponent(leadId)}`,
  );
}

export function getTimelineForLead(leadId: string): Promise<MemoryEvent[]> {
  return apiGet<MemoryEvent[]>(`api/memory/timeline/${encodeURIComponent(leadId)}`);
}
