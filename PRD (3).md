# PRD — NexaFlow Autonomous AI Sales Agent (AgentHack)

Stack: Next.js 14 (TS) · Tailwind + shadcn/ui · Zustand · PostgreSQL + Drizzle ORM · Supabase Auth · Next.js Server Actions · Claude API (Anthropic) · LangGraph · Pinecone · Vercel

---

## 1. Executive Summary

We are building an autonomous sales *system*, not a chatbot. Given a company's knowledge base (the NexaFlow AI dossier PDF) and a user-defined Ideal Customer Profile, the system should run the full sales lifecycle without a human writing a single email by hand:

`RAG → ICP → Lead Discovery → Cheap Filtering → Deep Research → Qualification → Service Matching → Decision-Maker ID → Personalized Outreach → Response Classification → Follow-Up → Meeting Scheduling → Admin Notification → Pipeline Persistence`

The judging weighs **required workflow correctness (70%)** far above extra features (15%) and frontend (15%), and **video (60%) over code (40%)**. This PRD is written to optimize for that: get the full pipeline demonstrably working end-to-end on 3-5 seeded/simulated leads, with visible reasoning (confidence scores + evidence) at every step, rather than polishing any single stage.

**Win condition for the demo:** one button press → PDF ingested → ICP entered → leads discovered → 1-2 qualified with visible % + reasoning → service matched → decision-maker found → personalized email actually sent → simulated reply comes in → classified → meeting booked → admin gets a WhatsApp/Slack ping with a briefing → pipeline board updates live. All in under 90 seconds of demo video.

---

## 2. User Personas

### Persona A — Sales Ops Admin ("Ayaan", NexaFlow's founder/CEO archetype)
- Uploads company PDF once, defines ICP, then wants the system to run mostly unattended.
- Cares about: lead quality over quantity, not looking spammy, being alerted only for real signal (meeting booked, hot reply), trusting that emails sent in his name are accurate and not hallucinated.
- Touchpoints: ICP form, pipeline dashboard, meeting reminder notification (WhatsApp), reviewing a lead's evidence trail before a call.

### Persona B — Prospect / Customer (receiving side)
- Never logs into the app. Interacts only via email (and optionally WhatsApp).
- Cares about: relevance (message actually reflects their business problem), not being spammed, an easy way to book a call.
- Touchpoints: inbound personalized email with meeting link → reply → (optional) WhatsApp thread → booked meeting.

### Persona C — Judge / Evaluator (implicit but real persona for a hackathon)
- Watches a 90-second video. Needs to *see* the pipeline move and *see* reasoning, not just a final state.
- Design implication: every stage transition in the UI must be visually obvious (toast, pipeline column move, confidence badge) — this is a PRD requirement, not just nice UX.

---

## 3. Core Feature List — Must-Have vs Nice-to-Have

Mapped to Challenge Requirements 1–17.

| # | Challenge Req | Feature | Priority |
|---|---|---|---|
| 1 | Company knowledge | PDF upload + text paste → chunk → embed → Pinecone | **Must** |
| 2 | ICP | Structured form (location, industry, size, special target) → stored as JSON | **Must** |
| 3 | Lead discovery | Web search (Tavily/SerpAPI) seeded by ICP → raw candidate list | **Must** |
| 3 | Cheap filtering | Cheap heuristic/LLM-lite pass (name, industry match, size signal) before deep research | **Must** |
| 4 | Deep research | Per-candidate: website scrape + news search + tech signals via Claude + web tools | **Must** |
| 5 | Qualification + confidence | LLM scoring against ICP + company services, with explanation string | **Must** |
| 6 | Not-qualified path | Explicit "Not Qualified" pipeline state with reason | **Must** |
| 7 | Service matching | RAG-grounded recommendation of exact NexaFlow offer | **Must** |
| 8 | Decision-maker ID | Role-prioritized contact discovery (title matched to recommended service) | **Must** |
| 9 | Personalized outreach | Claude-generated, evidence-cited, role-specific email draft | **Must** |
| 10 | Email + meeting link | Send via Resend/SMTP; Cal.com or generated booking link embedded | **Must** |
| 11 | Response classification | Inbound email/webhook → Claude classifies into 8 categories → drives next state | **Must** |
| 12 | Follow-up | Day 0 → wait 3 days (cron/Inngest) → Email #2 if no reply | **Must** |
| 13 | Meeting/admin automation | On meeting-finalized: WhatsApp to admin, 30-min-before reminder w/ briefing | Must (WhatsApp = Extra) |
| 14 | Memory | Short-term (LangGraph state) + long-term (Postgres tables) | **Must** |
| 15 | Pipeline view | Kanban board reflecting the 8+ states live | **Must** |
| 16 | End-to-end orchestration | LangGraph graph wiring all of the above | **Must** |
| Extra | WhatsApp integration (prospect-facing bot) | **Extra (official)** |
| Extra | Dynamic meeting link generation (new link per email) | **Extra (official)** |
| Extra | Deployed, publicly accessible website (Vercel) | **Extra (official)** |
| — | Admin approval UI for outreach drafts | Nice-to-have (self-chosen extra) |
| — | Pipeline conversion funnel chart | Nice-to-have (self-chosen extra) |
| — | Evidence/citation viewer per lead | Nice-to-have (self-chosen extra) |
| — | Objection auto-reply drafting | Nice-to-have (self-chosen extra) |
| — | Multi-lead batch run | Nice-to-have (self-chosen extra) |
| — | Auth / multi-tenant company support | Nice-to-have (single-tenant demo is fine) |

**Cut list if time runs short (in order of what to cut first):** additional custom extras (e.g. analytics charts) → deployed website (fallback: local demo + screen recording) → meeting link generation as a *dynamic per-email* feature (fallback: one static link) → WhatsApp-to-prospect (fallback: email-only outreach) → multi-tenant auth (use a single hardcoded admin user) → live web search for lead discovery (fall back to a seeded/mocked lead list of 8-10 fictional companies so the demo never depends on flaky third-party APIs).

**Note on extra features:** the challenge's official Extra Features list (15% of score) is:
1. **WhatsApp integration** — prospect-facing WhatsApp bot (agent messages the company on WhatsApp if a number is found), not just the admin-alert channel.
2. **Meeting link generation** — a *new* meeting link generated each time an email is sent, not a single static placeholder.
3. **Deployed website** — the app must be live on a public URL (Vercel), not just running locally.
4. Additional self-chosen extras for bonus credit (see section 3.1 below for our picks).

These three are treated as **must-attempt-if-time-allows**, scheduled explicitly in the Phase file rather than left as a vague stretch goal.

### 3.1 Additional Self-Chosen Extras (beyond the official three)

Ranked by effort-to-impact for a hackathon demo:

| Extra | Why it's worth it | Effort |
|---|---|---|
| Admin approval UI (approve/edit outreach draft before send) | Judges see the guardrail/groundedness story in action, not just an auto-sent email | Low — one modal + one Server Action |
| Live pipeline conversion funnel (simple bar chart: Discovered → Qualified → Contacted → Meeting) | Visually strong for the 90s demo video, reuses existing pipeline data, no new agent logic | Low |
| "Why this lead" evidence citation viewer (chunk IDs → highlighted source text) | Directly demonstrates the guardrail/no-invented-claims requirement the dossier repeatedly stresses | Medium |
| Objection auto-reply drafting (Claude drafts a reply to pricing/technical objections, admin approves) | Extends response-classification into a genuinely autonomous loop, not just categorization | Medium-High |
| Multi-lead batch run (kick off discovery→outreach for the whole ICP list in one click) | Shows the system operating as a "team," not a one-lead demo | Medium |



---

## 4. User Flow (Mermaid)

```mermaid
flowchart TD
    A[Upload Company PDF / Paste Text] --> B[RAG Ingestion: chunk + embed + Pinecone]
    B --> C[Define ICP: location, industry, size, target problem]
    C --> D[Lead Discovery: web search seeded by ICP]
    D --> E[Cheap Filtering: heuristic/LLM-lite pass]
    E -->|Rejected| E1[Discarded - not shown in pipeline]
    E -->|Passed| F[Deep Research Agent: site, news, tech, signals]
    F --> G[Qualification Agent: score % + explanation]
    G -->|Below threshold| G1[Pipeline: Not Qualified]
    G -->|Above threshold| H[Pipeline: Qualified]
    H --> I[Service Matching Agent: RAG-grounded recommendation]
    I --> J[Decision-Maker Identification: role-prioritized contacts]
    J --> K[Personalized Outreach Agent: role-specific email draft]
    K --> L[Send Email + Meeting Link] --> M[Pipeline: Contacted]
    M --> N{Reply received within 3 days?}
    N -->|No| O[Follow-up Agent: Email #2]
    O --> N
    N -->|Yes| P[Response Classification Agent]
    P -->|Positive/Meeting requested| Q[Pipeline: Interested]
    P -->|Objection/Question| R[Draft reply / escalate to admin]
    P -->|Not interested| S[Pipeline: Not Interested / Do Not Contact]
    Q --> T[Meeting Finalized: link + fixed time]
    T --> U[Pipeline: Meeting Scheduled]
    U --> V[WhatsApp Admin Alert: meeting confirmed]
    V --> W[30-min-before Reminder + Briefing: problem, service, objections]
    W --> X[Pipeline: Converted / Post-meeting outcome]
    R --> P
```

---

## 5. Acceptance Criteria (Gherkin)

### 5.1 Company Knowledge / RAG
```
Feature: Company knowledge ingestion

Scenario: Ingest a company PDF
  Given the admin is on the onboarding screen
  When they upload the NexaFlow company PDF
  Then the system extracts text, chunks it with section metadata
  And stores embeddings in a Pinecone namespace scoped to that company
  And a "Knowledge base ready" state is shown within 60 seconds

Scenario: Ingest via pasted text
  Given the admin pastes raw company description text instead of a PDF
  When they submit the form
  Then the same chunk/embed/store pipeline runs
  And no PDF-specific parsing step is required
```

### 5.2 ICP
```
Feature: Ideal Customer Profile definition

Scenario: Define ICP
  Given the knowledge base is ready
  When the admin fills location, industry, company size, and "what to target specially"
  Then the system stores a structured ICP record
  And the Lead Discovery agent is only enabled once an ICP exists
```

### 5.3 Lead Discovery & Cheap Filtering
```
Feature: Staged lead discovery

Scenario: Discover and cheaply filter leads
  Given a valid ICP
  When the admin triggers "Find Leads"
  Then the system searches for candidate companies matching ICP criteria
  And runs a cheap filter (no deep research) to discard obvious non-matches
  And only surfaces filtered candidates as "Potential" in the pipeline
```

### 5.4 Deep Research & Qualification
```
Feature: Qualification with confidence score

Scenario: Score a potential lead
  Given a "Potential" lead has passed cheap filtering
  When Deep Research completes (website, news, signals)
  Then the Qualification agent outputs a percentage score and a written rationale
  And the rationale cites at least one piece of retrieved evidence
  And leads below the configured threshold move to "Not Qualified" with a stated reason
  And leads at/above threshold move to "Qualified"
```

### 5.5 Service Matching & Decision-Makers
```
Feature: Service matching and contact identification

Scenario: Match a service from company knowledge
  Given a "Qualified" lead
  When the Service Matching agent runs
  Then it selects one service from the RAG-grounded company catalog only
  And it does not invent a service not present in the knowledge base

Scenario: Identify decision-makers
  Given a matched service
  When the Decision-Maker agent runs
  Then it returns 1-3 contacts prioritized by relevance to that service
  And each contact includes role and (if available) name/email
```

### 5.6 Outreach
```
Feature: Personalized outreach

Scenario: Generate and send outreach email
  Given a qualified lead with a matched service and a decision-maker
  When the Outreach agent drafts the email
  Then the email references only facts present in the research evidence or company KB
  And the email is role-specific to the contact's title
  And a meeting/booking link is embedded
  When the admin approves (or auto-send is enabled)
  Then the email is sent and the lead moves to "Contacted"
  And the outreach record (contact, role, score, service, message, evidence, timestamp) is persisted
```

### 5.7 Response Classification & Follow-up
```
Feature: Response handling

Scenario: Classify an inbound reply
  Given a "Contacted" lead
  When a reply is received (via webhook or simulated inbox)
  Then the system classifies it into one of the 8 defined categories
  And updates pipeline state accordingly

Scenario: Automatic follow-up
  Given a "Contacted" lead with no reply after 3 days
  When the follow-up scheduler runs
  Then a second, distinct email is generated and sent
  And this is logged as Follow-up #1
```

### 5.8 Meetings & Admin Automation
```
Feature: Meeting finalization and admin alerting

Scenario: Meeting confirmed
  Given a reply classified as "Meeting requested" or "Positive/Interested"
  When a time is finalized
  Then the lead moves to "Meeting Scheduled"
  And an admin WhatsApp message is sent with company, contact, and time
  And a reminder is scheduled for 30 minutes before the meeting
  And the reminder includes: customer problem, recommended service, key objections, discussion points
```

### 5.9 Memory & Pipeline
```
Feature: Persistent pipeline state

Scenario: Pipeline reflects lifecycle
  Given any lead moving through any agent step
  When that step completes
  Then the pipeline board updates the lead's column without a manual refresh
  And long-term memory (Postgres) retains full history: research, emails, replies, objections, scores, meetings
```

---

## 6. Technical Constraints

| Constraint | Detail | Mitigation |
|---|---|---|
| Claude API rate/cost | Deep research + qualification + outreach = multiple Claude calls per lead | Cap pipeline to top 5-8 leads for demo; use Haiku-tier reasoning for cheap filtering, reserve stronger reasoning for qualification/outreach |
| Web search API limits | Tavily/SerpAPI free tiers are low-volume | Seed a fallback JSON of 8-10 fictional prospect companies so the demo doesn't depend on live search succeeding |
| Email deliverability | Cold outbound to real inboxes risks spam flags / bounces mid-demo | Use Resend test mode or send only to team-owned inboxes during demo; log sends regardless of real delivery |
| Vercel function timeout | Serverless functions (10-60s depending on plan) too short for a multi-step agent chain | Run LangGraph orchestration as background jobs (Inngest / QStash + webhook callback) rather than a single blocking request |
| Pinecone latency/cold start | First query after idle can be slow | Warm the index at app boot (health-check ping); keep namespace small (single company for demo) |
| WhatsApp Business API | Requires approved templates + Meta app review | Use Twilio WhatsApp sandbox for hackathon demo (rejected: Baileys/open-wa — unofficial, session-based, too fragile to demo reliably); scope to "send to admin's own verified sandbox number" |
| Decision-maker enrichment (Apollo/Hunter/People Data Labs) | Free tiers have low match rates, and fictional demo companies (MetroCart, HarborHomes) won't resolve to real people at all | Not a blocker: `decisionMaker.node.ts` falls back to clearly-labeled role-only inferred contacts when enrichment returns nothing — this is itself consistent with the dossier's "avoid inventing capabilities" rule, so it's a feature of the design, not a gap |
| PDF table structure loss | Naive text extraction mangles the dossier's pricing/ICP/persona tables | Use PyMuPDF (`fitz`) block/line-mode extraction instead of a generic parser, chunked per page with section metadata |
| Response time expectation | Judges watch a 90s video — no step can visibly hang | Pre-warm caches before recording; show optimistic UI updates while the agent job runs asynchronously |
| No inventing capabilities | Dossier explicitly says never promise unrestricted capabilities | Prompt-enforce: Outreach/Service-Matching agents must cite RAG chunk IDs; add a guardrail check that flags any claim not traceable to a chunk |
