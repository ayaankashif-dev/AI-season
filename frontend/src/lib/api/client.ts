"use client";

import { browserAction, browserGet, browserUpload } from "@/lib/api-browser";
import type {
  ActionResult,
  Contact,
  DiscoveryJobStatus,
  Icp,
  IngestResult,
  LeadResponse,
  OutreachEmail,
  QualificationJobStatus,
  ResponseCategory,
  RetrievedChunk,
  WhatsAppMessage,
} from "@/lib/types";
import type { KanbanCard } from "@/components/pipeline/KanbanBoard";

/**
 * Mutations and polls issued from client components. Each one is a drop-in
 * replacement for the Server Action of the same name: it resolves to an
 * `ActionResult` and never throws, so `startTransition(async () => …)` call
 * sites keep working unchanged.
 *
 * Requests go to the same-origin proxy (/api/backend/*), which checks the
 * admin session and attaches the backend service token.
 */

// --- Knowledge base ---------------------------------------------------------

export function ingestCompanyPdf(
  formData: FormData,
): Promise<ActionResult<{ result: IngestResult }>> {
  return browserUpload<{ result: IngestResult }>(
    "/knowledge/ingest/pdf",
    formData,
  );
}

export function ingestCompanyText(input: {
  companyName: string;
  text: string;
  companyId?: string;
}): Promise<ActionResult<{ result: IngestResult }>> {
  return browserAction<{ result: IngestResult }>("/knowledge/ingest/text", input);
}

export function queryKnowledgeBase(input: {
  companyId: string;
  query: string;
  topK?: number;
}): Promise<ActionResult<{ results: RetrievedChunk[]; conflicting: RetrievedChunk[] }>> {
  return browserAction<{ results: RetrievedChunk[]; conflicting: RetrievedChunk[] }>(
    "/knowledge/query",
    input,
  );
}

// --- ICP + discovery --------------------------------------------------------

export function createIcp(input: {
  companyId: string;
  location?: string;
  industry?: string;
  companySizeMin?: number;
  companySizeMax?: number;
  specialTarget?: string;
}): Promise<ActionResult<{ icp: Icp }>> {
  return browserAction<{ icp: Icp }>("/icps", input);
}

export function startLeadDiscovery(input: {
  icpId: string;
}): Promise<ActionResult<{ jobId: string }>> {
  return browserAction<{ jobId: string }>("/leads/discovery", input);
}

export function getDiscoveryJobStatus(jobId: string): Promise<DiscoveryJobStatus> {
  return browserGet<DiscoveryJobStatus>(
    `/leads/discovery/${encodeURIComponent(jobId)}`,
  );
}

export function getPipelineCards(): Promise<KanbanCard[]> {
  return browserGet<KanbanCard[]>("/leads/pipeline-cards");
}

// --- Qualification ----------------------------------------------------------

export function startQualification(input: {
  companyId: string;
}): Promise<ActionResult<{ jobId: string }>> {
  return browserAction<{ jobId: string }>("/qualification/start", input);
}

export function getQualificationJobStatus(
  jobId: string,
): Promise<QualificationJobStatus> {
  return browserGet<QualificationJobStatus>(
    `/qualification/status/${encodeURIComponent(jobId)}`,
  );
}

// --- Outreach ---------------------------------------------------------------

export function draftOutreachForLead(input: {
  leadId: string;
}): Promise<ActionResult<{ email: OutreachEmail; contact: Contact }>> {
  return browserAction<{ email: OutreachEmail; contact: Contact }>(
    "/outreach/draft",
    input,
  );
}

export function approveAndSendOutreach(input: {
  leadId: string;
  emailId: string;
}): Promise<ActionResult<{ mode: "sent" | "logged" }>> {
  return browserAction<{ mode: "sent" | "logged" }>("/outreach/send", input);
}

// --- WhatsApp (prospect-facing) ---------------------------------------------

export function draftWhatsAppForLead(input: {
  leadId: string;
  contactId?: string;
}): Promise<ActionResult<{ message: WhatsAppMessage; contact: Contact }>> {
  return browserAction<{ message: WhatsAppMessage; contact: Contact }>(
    "/whatsapp/draft",
    input,
  );
}

export function approveAndSendWhatsApp(input: {
  leadId: string;
  messageId: string;
}): Promise<ActionResult<{ mode: "sent" | "logged" }>> {
  return browserAction<{ mode: "sent" | "logged" }>("/whatsapp/send", input);
}

export function setContactWhatsAppNumber(input: {
  contactId: string;
  whatsappNumber: string;
}): Promise<ActionResult<{ contact: Contact }>> {
  return browserAction<{ contact: Contact }>("/whatsapp/contact-number", input);
}

// --- Responses + follow-up --------------------------------------------------

export function ingestInboundResponse(input: {
  leadId: string;
  rawText: string;
  channel?: "email" | "whatsapp";
  outreachEmailId?: string;
}): Promise<
  ActionResult<{
    category: ResponseCategory;
    nextAction: string;
    response: LeadResponse;
  }>
> {
  return browserAction<{
    category: ResponseCategory;
    nextAction: string;
    response: LeadResponse;
  }>("/responses", input);
}

export function forceFollowUpNow(input: {
  leadId: string;
}): Promise<ActionResult<{ emailId: string; mode: "sent" | "logged" }>> {
  return browserAction<{ emailId: string; mode: "sent" | "logged" }>(
    "/follow-up/force",
    input,
  );
}

// --- Meetings ---------------------------------------------------------------

export function finalizeMeeting(input: {
  leadId: string;
  scheduledAt: string;
  meetingLink?: string;
}): Promise<ActionResult<{ meetingId: string }>> {
  return browserAction<{ meetingId: string }>("/meetings", input);
}

export function forceMeetingReminderNow(input: {
  meetingId: string;
}): Promise<ActionResult<{ sent: boolean; channel: string }>> {
  return browserAction<{ sent: boolean; channel: string }>(
    `/meetings/${encodeURIComponent(input.meetingId)}/remind`,
  );
}
