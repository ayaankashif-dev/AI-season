import {
  pgTable,
  uuid,
  text,
  varchar,
  integer,
  real,
  timestamp,
  jsonb,
  boolean,
  pgEnum,
} from "drizzle-orm/pg-core";

export const pipelineStageEnum = pgEnum("pipeline_stage", [
  "discovered",
  "potential",
  "researching",
  "qualified",
  "not_qualified",
  "contacted",
  "interested",
  "meeting_scheduled",
  "converted",
  "not_interested",
  "do_not_contact",
]);

export const responseCategoryEnum = pgEnum("response_category", [
  "positive_interested",
  "meeting_requested",
  "question",
  "pricing_objection",
  "technical_objection",
  "not_interested",
  "not_now",
  "wrong_person_referral",
  "other",
]);

// --- Company knowledge ---
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  rawSourceType: varchar("raw_source_type", { length: 20 }), // 'pdf' | 'text'
  pineconeNamespace: text("pinecone_namespace").notNull(),
  // Drives the "Knowledge base ready" state on /onboarding.
  ingestStatus: varchar("ingest_status", { length: 20 })
    .notNull()
    .default("pending"), // 'pending' | 'ready' | 'failed'
  ingestError: text("ingest_error"),
  chunkCount: integer("chunk_count").notNull().default(0),
  /** Which backend holds the vectors: 'pinecone' | 'local'. */
  vectorBackend: varchar("vector_backend", { length: 20 }),
  /** Which embedding provider produced them: 'pinecone' | 'voyage' | 'none'. */
  embeddingProvider: varchar("embedding_provider", { length: 20 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const knowledgeChunks = pgTable("knowledge_chunks", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .references(() => companies.id)
    .notNull(),
  chunkText: text("chunk_text").notNull(),
  sectionTitle: text("section_title"),
  pageNumber: integer("page_number"),
  pineconeVectorId: text("pinecone_vector_id").notNull(),
  /** Ordinal within the document, so citations can be shown in reading order. */
  chunkIndex: integer("chunk_index").notNull().default(0),
  /**
   * True for chunks from the dossier's "historical and conflicting records"
   * section. Downstream agents are prompted to prefer the most recent
   * recordDate when two chunks disagree.
   */
  hasConflict: boolean("has_conflict").notNull().default(false),
  /** Date attached to the statement, as written in the source (e.g. "March 2024"). */
  recordDate: text("record_date"),
  /** ISO-8601 normalization of recordDate, for ordering conflicting records. */
  recordDateIso: text("record_date_iso"),
  charCount: integer("char_count").notNull().default(0),
  /** Local fallback vector, used when Pinecone is not configured. */
  embedding: jsonb("embedding"),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- ICP ---
export const icps = pgTable("icps", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .references(() => companies.id)
    .notNull(),
  location: text("location"),
  industry: text("industry"),
  companySizeMin: integer("company_size_min"),
  companySizeMax: integer("company_size_max"),
  specialTarget: text("special_target"), // free-text problem/use-case focus
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Leads / Pipeline ---
export const leads = pgTable("leads", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .references(() => companies.id)
    .notNull(),
  icpId: uuid("icp_id").references(() => icps.id),
  prospectName: text("prospect_name").notNull(),
  website: text("website"),
  industry: text("industry"),
  blurb: text("blurb"),
  stage: pipelineStageEnum("stage").notNull().default("discovered"),
  cheapFilterPassed: boolean("cheap_filter_passed"),
  cheapFilterReason: text("cheap_filter_reason"),
  qualificationScore: real("qualification_score"), // 0-100
  qualificationRationale: text("qualification_rationale"),
  matchedServiceId: text("matched_service_id"), // service key from the RAG catalog
  matchedServiceRationale: text("matched_service_rationale"),
  matchedServiceChunkIds: jsonb("matched_service_chunk_ids"), // citation ids grounding the match
  notQualifiedReason: text("not_qualified_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const researchEvidence = pgTable("research_evidence", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  sourceType: varchar("source_type", { length: 30 }), // 'website' | 'news' | 'tech_signal' | 'funding'
  sourceUrl: text("source_url"),
  summary: text("summary").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Contacts / Decision-makers ---
export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  fullName: text("full_name"),
  role: text("role"), // 'CEO' | 'CTO' | 'Head of Support' etc.
  email: text("email"),
  // E.164 with the 'whatsapp:' prefix Twilio expects (whatsapp:+15551234567).
  // Nullable and rarely auto-populated: enrichment returns emails far more
  // reliably than mobile numbers, so this is usually filled in by hand from
  // the lead UI before a WhatsApp send.
  whatsappNumber: text("whatsapp_number"),
  relevanceRank: integer("relevance_rank"), // 1 = most relevant to matched service
  source: varchar("source", { length: 20 }).default("inferred"), // 'enriched' | 'inferred'
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Emails / Outreach ---
export const outreachEmails = pgTable("outreach_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  contactId: uuid("contact_id")
    .references(() => contacts.id)
    .notNull(),
  sequenceNumber: integer("sequence_number").notNull(), // 1 = initial, 2 = follow-up
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  evidenceChunkIds: jsonb("evidence_chunk_ids"), // citations grounding the email
  meetingLink: text("meeting_link"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

/**
 * Outbound prospect-facing WhatsApp messages. Deliberately outbound-only —
 * inbound replies land in `responses` with channel='whatsapp', the same row
 * shape email replies use, so classification and the engagement timeline stay
 * on one code path regardless of channel.
 *
 * Mirrors outreach_emails (draft row written with sentAt NULL, stamped on
 * approval) so the review-before-send flow is identical across channels.
 */
export const whatsappMessages = pgTable("whatsapp_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  contactId: uuid("contact_id")
    .references(() => contacts.id)
    .notNull(),
  sequenceNumber: integer("sequence_number").notNull(),
  body: text("body").notNull(),
  toNumber: text("to_number").notNull(),
  evidenceChunkIds: jsonb("evidence_chunk_ids"), // citations grounding the message
  meetingLink: text("meeting_link"),
  providerSid: text("provider_sid"), // Twilio message SID, null in logged/degraded mode
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Responses / Conversations ---
export const responses = pgTable("responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  outreachEmailId: uuid("outreach_email_id").references(() => outreachEmails.id),
  channel: varchar("channel", { length: 20 }).default("email"), // 'email' | 'whatsapp'
  rawText: text("raw_text").notNull(),
  category: responseCategoryEnum("category"),
  nextAction: text("next_action"),
  receivedAt: timestamp("received_at").defaultNow(),
});

// --- Meetings ---
export const meetings = pgTable("meetings", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  contactId: uuid("contact_id").references(() => contacts.id),
  scheduledAt: timestamp("scheduled_at").notNull(),
  meetingLink: text("meeting_link").notNull(),
  briefingProblem: text("briefing_problem"),
  briefingService: text("briefing_service"),
  briefingObjections: text("briefing_objections"),
  adminNotifiedAt: timestamp("admin_notified_at"),
  reminderSentAt: timestamp("reminder_sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Memory ---
export const shortTermMemory = pgTable("short_term_memory", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  graphRunId: text("graph_run_id").notNull(), // LangGraph thread/run id
  state: jsonb("state").notNull(), // full agent state snapshot for resumability
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const longTermMemory = pgTable("long_term_memory", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id")
    .references(() => leads.id)
    .notNull(),
  eventType: varchar("event_type", { length: 40 }).notNull(), // 'research' | 'email_sent' | 'reply' | 'objection' | 'score_update' | 'meeting'
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export type PipelineStage = (typeof pipelineStageEnum.enumValues)[number];
export type ResponseCategory = (typeof responseCategoryEnum.enumValues)[number];
export type Lead = typeof leads.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type KnowledgeChunk = typeof knowledgeChunks.$inferSelect;
export type Icp = typeof icps.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type ResearchEvidence = typeof researchEvidence.$inferSelect;
export type OutreachEmail = typeof outreachEmails.$inferSelect;
export type WhatsAppMessage = typeof whatsappMessages.$inferSelect;
export type LeadResponse = typeof responses.$inferSelect;
export type Meeting = typeof meetings.$inferSelect;
export type MemoryEvent = typeof longTermMemory.$inferSelect;
