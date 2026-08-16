/**
 * Wire types for the Railway backend's API.
 *
 * These mirror `backend/src/services/db/schema.ts`, with one deliberate
 * difference: every `timestamp` column arrives as an ISO-8601 **string**,
 * because it crossed a JSON boundary. Drizzle's `$inferSelect` types say
 * `Date`, which was true when the UI imported them directly — it is not true
 * anymore, and typing them as `Date` here would let `x.toLocaleString()`
 * compile and then throw at runtime.
 *
 * The frontend and backend are deployed separately and share no package, so
 * these are maintained by hand. When a schema column changes, change it here
 * too — nothing will catch the drift at build time.
 */

export type PipelineStage =
  | "discovered"
  | "potential"
  | "researching"
  | "qualified"
  | "not_qualified"
  | "contacted"
  | "interested"
  | "meeting_scheduled"
  | "converted"
  | "not_interested"
  | "do_not_contact";

export type ResponseCategory =
  | "positive_interested"
  | "meeting_requested"
  | "question"
  | "pricing_objection"
  | "technical_objection"
  | "not_interested"
  | "not_now"
  | "wrong_person_referral"
  | "other";

/** Every mutating endpoint returns this shape — never a thrown error. */
export type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string };

export type Company = {
  id: string;
  name: string;
  rawSourceType: string | null;
  pineconeNamespace: string;
  ingestStatus: string;
  ingestError: string | null;
  chunkCount: number;
  vectorBackend: string | null;
  embeddingProvider: string | null;
  createdAt: string | null;
};

export type Icp = {
  id: string;
  companyId: string;
  location: string | null;
  industry: string | null;
  companySizeMin: number | null;
  companySizeMax: number | null;
  specialTarget: string | null;
  createdAt: string | null;
};

export type Lead = {
  id: string;
  companyId: string;
  icpId: string | null;
  prospectName: string;
  website: string | null;
  industry: string | null;
  blurb: string | null;
  stage: PipelineStage;
  cheapFilterPassed: boolean | null;
  cheapFilterReason: string | null;
  qualificationScore: number | null;
  qualificationRationale: string | null;
  matchedServiceId: string | null;
  matchedServiceRationale: string | null;
  matchedServiceChunkIds: unknown;
  notQualifiedReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ResearchEvidence = {
  id: string;
  leadId: string;
  sourceType: string | null;
  sourceUrl: string | null;
  summary: string;
  createdAt: string | null;
};

export type Contact = {
  id: string;
  leadId: string;
  fullName: string | null;
  role: string | null;
  email: string | null;
  /** Normalized `whatsapp:+E164`, or null when no number is known. */
  whatsappNumber: string | null;
  relevanceRank: number | null;
  source: string | null;
  createdAt: string | null;
};

export type OutreachEmail = {
  id: string;
  leadId: string;
  contactId: string;
  sequenceNumber: number;
  subject: string;
  body: string;
  evidenceChunkIds: unknown;
  meetingLink: string | null;
  sentAt: string | null;
  createdAt: string | null;
};

export type OutreachEmailWithContact = OutreachEmail & {
  contactName: string | null;
  contactRole: string | null;
  contactEmail: string | null;
  contactSource: string | null;
};

/** Outbound only — inbound WhatsApp replies arrive as LeadResponse rows. */
export type WhatsAppMessage = {
  id: string;
  leadId: string;
  contactId: string;
  sequenceNumber: number;
  body: string;
  toNumber: string;
  evidenceChunkIds: unknown;
  meetingLink: string | null;
  providerSid: string | null;
  sentAt: string | null;
  createdAt: string | null;
};

export type WhatsAppMessageWithContact = WhatsAppMessage & {
  contactName: string | null;
  contactRole: string | null;
};

export type LeadResponse = {
  id: string;
  leadId: string;
  outreachEmailId: string | null;
  channel: string | null;
  rawText: string;
  category: ResponseCategory | null;
  nextAction: string | null;
  receivedAt: string | null;
};

export type Meeting = {
  id: string;
  leadId: string;
  contactId: string | null;
  scheduledAt: string;
  meetingLink: string;
  briefingProblem: string | null;
  briefingService: string | null;
  briefingObjections: string | null;
  adminNotifiedAt: string | null;
  reminderSentAt: string | null;
  createdAt: string | null;
};

export type MeetingWithContact = Meeting & {
  contactName: string | null;
  contactRole: string | null;
};

export type MemoryEvent = {
  id: string;
  leadId: string;
  eventType: string;
  payload: unknown;
  createdAt: string | null;
};

/** Chunk shape returned by the knowledge-base retrieval probe. */
export type RetrievedChunk = {
  /** Stable vector id: `${companyId}::${chunkIndex}`. */
  id: string;
  text: string;
  sectionTitle: string | null;
  pageNumber: number;
  chunkIndex: number;
  hasConflict: boolean;
  recordDate: string | null;
  recordDateIso: string | null;
  containsTable: boolean;
  charCount: number;
  score: number;
  /** How the match was found — vectors when embeddings exist, else lexical. */
  matchedBy: "vector" | "lexical";
};

export type IngestResult = {
  companyId: string;
  chunkCount: number;
  pageCount: number;
  extractor: string;
  embeddingProvider: string;
  vectorBackend: string;
  conflictChunkCount: number;
  tableChunkCount: number;
};

export type LeadDetail = {
  lead: Lead;
  evidence: ResearchEvidence[];
  contacts: Contact[];
  icp: Icp | null;
};

export type DiscoveryJobStatus = {
  id: string;
  icpId: string;
  status: "running" | "completed" | "failed";
  leadsFound: number;
  totalCandidates: number;
  error?: string;
  startedAt: number;
  completedAt?: number;
};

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
