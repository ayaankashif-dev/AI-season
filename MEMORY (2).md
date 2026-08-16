# MEMORY — NexaFlow Autonomous Sales Agent (Developer/Codebase Guide)

This file is the persistent context doc for the codebase. Keep it updated as decisions change — Claude Code should read this before touching the pipeline.

---

## 1. Folder Structure

```
nexaflow-sales-agent/
├── .env.example
├── drizzle.config.ts
├── next.config.mjs
├── src/
│   ├── app/
│   │   ├── (dashboard)/
│   │   │   ├── onboarding/page.tsx          # PDF upload / paste text
│   │   │   ├── icp/page.tsx                 # ICP form
│   │   │   ├── pipeline/page.tsx            # Kanban board (Zustand-backed)
│   │   │   ├── leads/[id]/page.tsx          # Lead detail: evidence, score, emails, timeline
│   │   │   └── layout.tsx
│   │   ├── api/
│   │   │   ├── webhooks/email-inbound/route.ts     # Resend/Postmark inbound webhook
│   │   │   ├── webhooks/whatsapp/route.ts          # Twilio WhatsApp webhook
│   │   │   ├── cron/follow-up/route.ts             # Vercel Cron -> triggers Inngest event
│   │   │   ├── cron/meeting-reminder/route.ts
│   │   │   └── jobs/[jobId]/status/route.ts        # poll job status for async agent runs
│   │   └── layout.tsx
│   ├── actions/                              # Next.js Server Actions (thin, call services/)
│   │   ├── knowledge.actions.ts
│   │   ├── icp.actions.ts
│   │   ├── leads.actions.ts
│   │   ├── outreach.actions.ts
│   │   ├── responses.actions.ts
│   │   ├── meetings.actions.ts
│   │   └── pipeline.actions.ts
│   ├── agents/                                # LangGraph nodes, one file per agent
│   │   ├── graph.ts                           # main StateGraph definition + edges
│   │   ├── state.ts                           # shared graph state type (short-term memory)
│   │   ├── nodes/
│   │   │   ├── discovery.node.ts
│   │   │   ├── cheapFilter.node.ts
│   │   │   ├── deepResearch.node.ts
│   │   │   ├── qualification.node.ts
│   │   │   ├── serviceMatch.node.ts
│   │   │   ├── decisionMaker.node.ts
│   │   │   ├── outreach.node.ts
│   │   │   ├── whatsappOutreach.node.ts        # prospect-facing WhatsApp send, mirrors outreach.node.ts
│   │   │   ├── responseClassify.node.ts
│   │   │   ├── followUp.node.ts
│   │   │   └── meeting.node.ts
│   ├── services/                              # external integrations, DB access, pure logic
│   │   ├── rag/
│   │   │   ├── extractPdf.ts                  # PyMuPDF (fitz) extraction, table/section-aware
│   │   │   ├── chunk.ts                       # PDF/text -> chunks with metadata
│   │   │   ├── embed.ts                       # Claude/Voyage embeddings -> Pinecone upsert
│   │   │   └── retrieve.ts                    # query Pinecone, return cited chunks
│   │   ├── claude/
│   │   │   ├── client.ts                      # Anthropic SDK wrapper
│   │   │   └── prompts/                       # one prompt template file per agent
│   │   ├── search/
│   │   │   ├── webSearch.ts                   # Tavily wrapper + seeded fallback data
│   │   │   ├── pageScrape.ts                   # Playwright, gated behind needsPageScrape check
│   │   │   └── contactEnrich.ts                 # Apollo/Hunter/People Data Labs wrapper + role-only fallback
│   │   ├── email/
│   │   │   └── resend.ts
│   │   ├── whatsapp/
│   │   │   ├── twilio.ts                      # admin alerts (sandbox, one-way)
│   │   │   └── cloudApi.ts                    # prospect-facing bot (Meta WhatsApp Cloud API, reused from ShelfWatch webhook pattern)
│   │   ├── calendar/
│   │   │   └── cal.ts                         # Cal.com API, generates a NEW link per call (extra feature — no caching/reuse across emails)
│   │   └── db/
│   │       ├── schema.ts                      # Drizzle schema (see section 3)
│   │       └── queries/                       # typed query helpers per table
│   ├── stores/
│   │   └── pipelineStore.ts                   # Zustand store, hydrated from server + live-updated
│   ├── lib/
│   │   ├── inngest.ts                         # background job client
│   │   ├── supabase.ts                        # auth client
│   │   └── guardrails.ts                      # "no invented claims" citation check
│   └── components/
│       ├── pipeline/KanbanBoard.tsx
│       ├── leads/LeadCard.tsx, EvidencePanel.tsx, ScoreBadge.tsx
│       └── ui/  (shadcn)
└── inngest/
    └── functions.ts                           # durable functions: run-pipeline, follow-up, reminder
```

**Module responsibility rule:** `app/` never talks to Claude/Pinecone/DB directly — it calls `actions/`, which call `services/` or dispatch to `agents/graph.ts`. This keeps the LangGraph orchestration testable outside of Next.js request/response cycles.

---

## 2. Key Architecture Decisions & Trade-offs

| Decision | Why | Trade-off accepted |
|---|---|---|
| LangGraph as a durable background job (via Inngest), not a blocking Server Action | Vercel serverless functions time out; a full lead pipeline (discovery→outreach) can take minutes | More moving parts (Inngest + webhook polling UI) vs. a simple synchronous call |
| Pinecone namespace = one per company, not per lead | Single-tenant demo doesn't need per-lead isolation; simpler ingestion | Not multi-tenant-ready out of the box — acceptable for hackathon scope |
| Cheap filtering done with a smaller/cheaper Claude call (short prompt, no tools) before Deep Research | Deep research + qualification are the expensive steps; filtering early saves cost/time on the demo's live budget | Cheap filter may occasionally discard a borderline-good lead — acceptable, matches challenge's explicit "staged process" requirement |
| Seeded fallback lead list (8-10 fictional companies with pre-baked "web presence" data) | Live web search APIs are the single biggest demo-day failure risk | Less impressive "real" lead gen in judging, but 70% of score is "required features working perfectly" — a working demo beats a flaky real one |
| Guardrail layer (`lib/guardrails.ts`) checks that outreach/service-matching text only references retrieved chunk IDs or research evidence IDs | Dossier explicitly penalizes "inventing capabilities"; judges are told to check groundedness | Adds a post-generation validation pass (re-prompt Claude to re-check, or regex-cite-check) — extra latency/cost per email |
| Zustand for pipeline UI state, hydrated from Postgres and updated via polling (not websockets) for the hackathon | Websockets/Supabase Realtime add setup risk in 36 hours | Pipeline updates on a 3-5s poll interval instead of instant push — fine for a demo |
| Twilio WhatsApp Sandbox instead of full Meta WhatsApp Business API | Meta app review takes days; sandbox is instant | Only works to pre-verified sandbox numbers (fine — admin alerts only go to the admin's own number) |

---

## 3. Database Schema (Drizzle ORM)

```typescript
// src/services/db/schema.ts
import { pgTable, uuid, text, varchar, integer, real, timestamp, jsonb, boolean, pgEnum } from "drizzle-orm/pg-core";

export const pipelineStageEnum = pgEnum("pipeline_stage", [
  "discovered", "potential", "researching", "qualified", "not_qualified",
  "contacted", "interested", "meeting_scheduled", "converted",
  "not_interested", "do_not_contact",
]);

export const responseCategoryEnum = pgEnum("response_category", [
  "positive_interested", "meeting_requested", "question",
  "pricing_objection", "technical_objection", "not_interested",
  "not_now", "wrong_person_referral", "other",
]);

// --- Company knowledge ---
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  rawSourceType: varchar("raw_source_type", { length: 20 }), // 'pdf' | 'text'
  pineconeNamespace: text("pinecone_namespace").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const knowledgeChunks = pgTable("knowledge_chunks", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").references(() => companies.id).notNull(),
  chunkText: text("chunk_text").notNull(),
  sectionTitle: text("section_title"),
  pageNumber: integer("page_number"),
  pineconeVectorId: text("pinecone_vector_id").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- ICP ---
export const icps = pgTable("icps", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").references(() => companies.id).notNull(),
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
  companyId: uuid("company_id").references(() => companies.id).notNull(),
  icpId: uuid("icp_id").references(() => icps.id),
  prospectName: text("prospect_name").notNull(),
  website: text("website"),
  industry: text("industry"),
  stage: pipelineStageEnum("stage").notNull().default("discovered"),
  cheapFilterPassed: boolean("cheap_filter_passed"),
  qualificationScore: real("qualification_score"), // 0-100
  qualificationRationale: text("qualification_rationale"),
  matchedServiceId: text("matched_service_id"), // references a service key from RAG catalog
  matchedServiceRationale: text("matched_service_rationale"),
  notQualifiedReason: text("not_qualified_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const researchEvidence = pgTable("research_evidence", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
  sourceType: varchar("source_type", { length: 30 }), // 'website' | 'news' | 'tech_signal' | 'funding'
  sourceUrl: text("source_url"),
  summary: text("summary").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Contacts / Decision-makers ---
export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
  fullName: text("full_name"),
  role: text("role"), // 'CEO' | 'CTO' | 'Head of Support' etc.
  email: text("email"),
  relevanceRank: integer("relevance_rank"), // 1 = most relevant to matched service
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Emails / Outreach ---
export const outreachEmails = pgTable("outreach_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
  contactId: uuid("contact_id").references(() => contacts.id).notNull(),
  sequenceNumber: integer("sequence_number").notNull(), // 1 = initial, 2 = follow-up
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  evidenceChunkIds: jsonb("evidence_chunk_ids"), // citations used to ground the email
  meetingLink: text("meeting_link"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

// --- Responses / Conversations ---
export const responses = pgTable("responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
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
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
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
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
  graphRunId: text("graph_run_id").notNull(), // LangGraph thread/run id
  state: jsonb("state").notNull(), // full agent state snapshot for resumability
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const longTermMemory = pgTable("long_term_memory", {
  id: uuid("id").primaryKey().defaultRandom(),
  leadId: uuid("lead_id").references(() => leads.id).notNull(),
  eventType: varchar("event_type", { length: 40 }).notNull(), // 'research' | 'email_sent' | 'reply' | 'objection' | 'score_update' | 'meeting'
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});
```

**Note:** `longTermMemory` is intentionally an append-only event log (not just relying on the normalized tables above) — this is what the challenge means by "long-term memory: company history, contacts, emails, replies, objections, lead scores, follow-ups, meetings, and final sales status" as a queryable timeline per lead, independent of any single table's current-state view.

---

## 4. Server Action Signatures

```typescript
// actions/knowledge.actions.ts
async function ingestCompanyPdf(formData: FormData): Promise<{ companyId: string }>
async function ingestCompanyText(input: { companyName: string; text: string }): Promise<{ companyId: string }>

// actions/icp.actions.ts
async function createIcp(input: {
  companyId: string; location: string; industry: string;
  companySizeMin?: number; companySizeMax?: number; specialTarget: string;
}): Promise<{ icpId: string }>

// actions/leads.actions.ts
async function startLeadDiscovery(input: { icpId: string }): Promise<{ jobId: string }>
async function getPipelineSnapshot(companyId: string): Promise<LeadWithStage[]>
async function getLeadDetail(leadId: string): Promise<LeadDetail> // includes evidence, contacts, emails, responses, meetings

// actions/outreach.actions.ts
async function approveAndSendOutreach(input: { leadId: string; emailId: string }): Promise<{ sent: boolean }>
async function generateFollowUp(leadId: string): Promise<{ emailId: string }>
async function sendWhatsappOutreach(input: { leadId: string; contactId: string }): Promise<{ sent: boolean }>
// ^ extra feature — only called if research turned up a WhatsApp number for the prospect company

// actions/responses.actions.ts
async function ingestInboundResponse(input: { leadId: string; rawText: string; channel: "email" | "whatsapp" }): Promise<{ category: string; nextAction: string }>

// actions/meetings.actions.ts
async function finalizeMeeting(input: { leadId: string; scheduledAt: string; meetingLink?: string }): Promise<{ meetingId: string }>
async function sendMeetingReminder(meetingId: string): Promise<{ sent: boolean }> // called by cron

// actions/pipeline.actions.ts
async function moveLeadStage(input: { leadId: string; stage: PipelineStage; reason?: string }): Promise<void>
```

All actions are thin: validate input (zod) → call `services/` or enqueue an Inngest event → return immediately with a `jobId` for long-running work so the UI can poll `/api/jobs/[jobId]/status`.

---

## 5. Agent Orchestration Design (LangGraph)

**Graph state (`agents/state.ts`) = short-term memory:**
```typescript
type SalesAgentState = {
  companyId: string;
  icp: Icp;
  candidateLead: RawCandidate | null;
  cheapFilterResult: { passed: boolean; reason: string } | null;
  researchEvidence: EvidenceItem[];
  qualification: { score: number; rationale: string } | null;
  matchedService: { serviceKey: string; rationale: string; citedChunkIds: string[] } | null;
  decisionMakers: Contact[];
  draftEmail: { subject: string; body: string; citedChunkIds: string[] } | null;
  currentStage: PipelineStage;
  errors: string[];
};
```

**Graph edges (conditional):**
```
discovery -> cheapFilter
cheapFilter -[passed=false]-> END (mark discarded)
cheapFilter -[passed=true]-> deepResearch
deepResearch -> qualification
qualification -[score < threshold]-> notQualified -> END
qualification -[score >= threshold]-> serviceMatch
serviceMatch -> decisionMaker
decisionMaker -> outreachDraft
outreachDraft -> END (waits for human approval OR auto-send flag, then a separate "send" graph run persists + emails)
```

A **second, event-driven graph** (`responseGraph`) is triggered by the inbound webhook:
```
responseClassify -> [positive/meeting] -> meetingNode -> END
                  -> [objection/question] -> draftReplyNode -> END (human review)
                  -> [not_interested] -> pipelineUpdate("not_interested") -> END
```

A **third, scheduled graph** (`followUpGraph`) is triggered by Vercel Cron -> Inngest event every hour, querying leads in `contacted` stage with `sentAt < now() - 3 days` and no response, then running `followUp.node.ts`.

Each node writes its output into `short_term_memory` (as a JSONB snapshot keyed by `graphRunId`) for resumability, and appends a row to `long_term_memory` on every meaningful transition — this is the mechanism satisfying requirement 14.

---

## 6. Environment Variables (`.env.example`)

```bash
# Database
DATABASE_URL=postgresql://user:password@host:5432/nexaflow_sales

# Supabase Auth
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Claude / Anthropic
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL_HEAVY=claude-opus-4-8      # qualification, outreach, service matching
ANTHROPIC_MODEL_LIGHT=claude-haiku-4-5-20251001  # cheap filtering, classification

# Pinecone
PINECONE_API_KEY=
PINECONE_INDEX_NAME=nexaflow-knowledge
PINECONE_ENVIRONMENT=

# Web search (lead discovery + deep research)
TAVILY_API_KEY=
# Fallback flag: if true, use seeded mock leads instead of live search
USE_SEEDED_LEADS=true
# Optional: enable Playwright page scraping when Tavily evidence is too thin
ENABLE_PAGE_SCRAPE=false

# Decision-maker enrichment (optional — falls back to role-only inferred contacts)
APOLLO_API_KEY=
HUNTER_API_KEY=

# Email
RESEND_API_KEY=
RESEND_INBOUND_WEBHOOK_SECRET=
FROM_EMAIL=sales@nexaflow.ai

# WhatsApp (Twilio Sandbox)
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
ADMIN_WHATSAPP_NUMBER=whatsapp:+92XXXXXXXXXX

# Calendar / meeting link
CAL_COM_API_KEY=
CAL_COM_EVENT_TYPE_ID=

# Background jobs
INNGEST_EVENT_KEY=
INNGEST_SIGNING_KEY=

# Vercel Cron secret (protect cron routes)
CRON_SECRET=
```

---

## 7. External API Integrations

Per AgentHack's "Helpful Technologies & APIs" reference sheet, none of these are mandated — this table records what we picked from that list and why, plus the fallback path for each.

| Integration | Purpose | Why this pick over listed alternatives | Fallback if unavailable |
|---|---|---|---|
| Tavily | Lead discovery search, deep research (news/signals) | Simpler API surface than Serper/Google/Bing Search API for a 36h build; native "answer summarization" mode reduces a post-processing step | `USE_SEEDED_LEADS=true` → static JSON of fictional prospects |
| Playwright (optional, deep research only) | Scrape a candidate's website homepage/about page when Tavily's summary is too thin for qualification evidence | Listed as a research tool; only reached for if Tavily content is insufficient — adds latency, so gated behind a `needsPageScrape` check in `deepResearch.node.ts` | Skip scraping, rely on search-snippet evidence only — qualification still runs, just with thinner evidence |
| Apollo / Hunter / People Data Labs (decision-maker enrichment) | Real contact discovery (name, verified email) for `decisionMaker.node.ts` | Listed explicitly under "Web & Company Research" as enrichment options; Apollo has the most generous free tier for a hackathon | If no enrichment API key configured, `decisionMaker.node.ts` falls back to role-only inferred contacts (e.g., "Operations Manager — ops@[domain]"), clearly labeled as inferred, not verified — matches the dossier's "avoid inventing capabilities" rule since we never claim a fabricated name is real |
| PyMuPDF (`fitz`) | PDF text + layout extraction for company knowledge ingestion, replacing a generic `pdf-parse` | Better table/section structure preservation than naive text extraction — directly addresses the "table-heavy PDF pages losing structure" risk flagged in Phase Hours 4-8 | If PyMuPDF unavailable in the JS/Vercel runtime, run extraction as a one-off Python preprocessing script (or an Inngest function calling a small Python microservice) rather than blocking the Next.js build |
| Resend (or Postmark) | Outbound email + inbound reply webhook | Simpler inbound-webhook setup than Gmail API/SendGrid/Mailgun for a hackathon timeline; no OAuth flow required | Log-only mode: write email to DB, mark "sent" without real delivery |
| Twilio WhatsApp Sandbox | Admin meeting alerts + 30-min reminder | Instant sandbox activation vs. WhatsApp Business Platform/Cloud API's app-review wait; Baileys/open-wa (unofficial, session-based) rejected as too fragile to demo reliably | Fall back to email-to-admin if Twilio creds missing |
| Meta WhatsApp Cloud API | Prospect-facing outreach bot (extra feature #1) — reuses the exact webhook/verify-token pattern already proven in ShelfWatch | Official API (not sandbox) is required here since it messages real prospect numbers, not just the admin's own sandbox-joined number; Twilio sandbox can't message arbitrary numbers | If a prospect has no discoverable WhatsApp number in research evidence, skip WhatsApp for that lead and rely on email outreach only — never block the pipeline on this |
| Cal.com API (or static link generator) | Meeting booking link | Simpler self-serve API than Google Calendar API + Google Meet for a single demo flow | Generate a deterministic placeholder link `https://cal.com/nexaflow/demo-{leadId}` |
| Pinecone | Vector store for company knowledge RAG | Managed, zero-ops vs. self-hosting Qdrant/Chroma/FAISS — one less service to deploy in 36 hours | N/A — required for core RAG requirement; no substitute in scope |
| Anthropic Claude | All reasoning agents + embeddings-adjacent summarization | N/A — core requirement | N/A |
| Redis (optional, stretch) | Fast short-term scratch state / job queue if Inngest's built-in state proves too slow for live polling | Listed under "Memory & Databases"; only added if Inngest's own durability isn't fast enough for the UI's 3-5s poll | Not used by default — Postgres `short_term_memory` JSONB snapshot is sufficient for hackathon scale |

**Deliberately not used:** LangChain/LlamaIndex (LangGraph alone is enough orchestration surface for this scope; adding LangChain on top is redundant complexity), MongoDB (Postgres/Drizzle already covers relational + JSONB needs), Streamlit/FastAPI (frontend/backend is fixed as Next.js per the chosen stack), MCP and A2A protocols (interesting for multi-agent tool standardization but add integration overhead with no judged requirement asking for them specifically — LangGraph's native tool-calling covers what we need).

---

## 8. Deployment Checklist (Vercel)

**Reminder: "Deployed website" is one of the three official extra features (15% of score) — a working `localhost` demo alone does not earn this point. Budget real time for this, don't treat it as an afterthought at Hour 35.**

1. `vercel env pull` locally to confirm all `.env.example` vars are set in the Vercel project (Production + Preview).
2. Set `DATABASE_URL` to Supabase's pooled connection string (not direct) for serverless compatibility.
3. Run `pnpm drizzle-kit push` against production DB before first deploy (or as a `vercel-build` prestep).
4. Configure Vercel Cron in `vercel.json`:
   ```json
   {
     "crons": [
       { "path": "/api/cron/follow-up", "schedule": "0 * * * *" },
       { "path": "/api/cron/meeting-reminder", "schedule": "*/5 * * * *" }
     ]
   }
   ```
5. Register Inngest app URL (`/api/inngest`) with the Inngest dashboard for the production deployment.
6. Point Resend inbound webhook and Twilio WhatsApp webhook at the deployed `/api/webhooks/*` routes (not localhost) — do this the night before the demo, not during.
7. Verify Pinecone index exists and is warmed (send one dummy query) right after deploy.
8. Smoke test the full pipeline against a seeded lead end-to-end in production before recording the demo video.
9. Set `CRON_SECRET` and verify cron routes reject unauthenticated requests.
10. Confirm function regions are close to the Postgres/Pinecone region to avoid latency stacking across the multi-step agent chain.
