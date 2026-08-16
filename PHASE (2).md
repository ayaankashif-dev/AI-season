# PHASE — 36-Hour Build Roadmap

Guiding rule: **70% of score is "required features working perfectly."** Every phase below protects that by front-loading the boring-but-load-bearing plumbing (schema, RAG, orchestration skeleton) so the last 8 hours are spent on reliability and the demo, not on architecture surprises.

---

## Hours 0–4: Project Setup, Database Schema, Authentication

**Deliverables**
- Next.js 14 + TS repo scaffolded, Tailwind + shadcn/ui installed, Zustand configured.
- Drizzle schema (full schema from MEMORY.md section 3) written and pushed to a Supabase Postgres instance.
- Supabase Auth wired with a single hardcoded admin account (no multi-tenant signup flow).
- `.env.example` fully populated; local `.env.local` working for all core services (Anthropic, Pinecone, Supabase).
- Empty pipeline board page renders with 8 static columns.
- `/api/webhooks/whatsapp/route.ts` and `/api/webhooks/email-inbound/route.ts` scaffolded (even as stub 200-OK handlers) so webhook URLs exist for early Vercel deployment and Meta/Resend registration.
- First `vercel deploy` done today, not saved for Hour 35 — deployed website is a scored extra feature, and an early deploy surfaces env/config issues while there's still time to fix them.

**Done looks like:** `pnpm dev` runs, admin can log in, `/pipeline` renders empty columns, `drizzle-kit studio` shows all tables.

**Key technical challenges:** Drizzle + Supabase pooled connection string quirks in serverless; getting `pgEnum` migrations right the first time (changing enums later is painful).

**Dependencies:** None — this blocks everything else.

**Fallback if behind:** Skip Supabase Auth entirely, hardcode `ADMIN_MODE=true` behind a single env var and no login screen. Auth is not a judged requirement.

---

## Hours 4–8: RAG Implementation, Company Knowledge Ingestion

**Deliverables**
- PDF upload endpoint → text extraction via PyMuPDF (`fitz`) → chunking with section/page metadata. PyMuPDF chosen over a generic `pdf-parse` specifically because it preserves table structure better, which matters for the dossier's pricing/ICP/persona tables.
- Text-paste ingestion path using the same chunker.
- Embedding generation + Pinecone upsert, namespaced per company.
- `retrieve.ts` returning top-k chunks with citation metadata for a given query.
- Manual test: ask "what does NexaFlow charge for a WhatsApp assistant?" → correct chunk retrieved from the pricing table.

**Done looks like:** Uploading the actual NexaFlow dossier PDF produces retrievable, correctly-cited chunks for at least 5 manually spot-checked queries covering pricing, services, ICP, case studies, and the conflicting-records page (27) — the retrieval should be able to surface *both* old and new statements so downstream agents can apply the recency rule.

**Key technical challenges:** Table-heavy PDF pages (pricing table, ICP table) losing structure on naive text extraction — PyMuPDF's block/line extraction mode + chunk-by-page preserves table rows as semi-structured text, avoiding raw paragraph-split corruption. Section 27 (conflicting records) needs its own metadata tag (`hasConflict: true`, `recordDate`) so agents can be prompted to prefer recency.

**Dependencies:** Requires DB schema (companies, knowledgeChunks) from Hours 0–4.

**Fallback if behind:** Skip page-level metadata precision; chunk by fixed token windows with overlap. Groundedness still works, just less precise citation granularity.

---

## Hours 8–12: ICP Definition UI, Lead Discovery (Search + Cheap Filtering)

**Deliverables**
- ICP form (location, industry, size range, special-target free text) → `createIcp` action.
- `discovery.node.ts`: Tavily search seeded by ICP terms → raw candidate list (company name + website + short blurb).
- Seeded fallback dataset: 8-10 fictional companies (e.g., a Karachi logistics company, a Lahore real-estate network, a UAE e-commerce brand) hand-written to plausibly match NexaFlow's ICP table (page 12 of dossier) — used when `USE_SEEDED_LEADS=true` or live search fails.
- `cheapFilter.node.ts`: cheap Claude Haiku call — given ICP + candidate blurb, output pass/fail + one-line reason, no tool calls.
- Candidates that pass appear in pipeline as "Potential."

**Done looks like:** Triggering "Find Leads" from the ICP page populates 5-8 "Potential" cards on the pipeline board within ~20 seconds, each with a one-line cheap-filter reason visible on hover/click.

**Key technical challenges:** Live search returning noisy/irrelevant results for a South-Asia-specific ICP; budget most of this phase's risk-mitigation on the seeded dataset rather than fighting search relevance.

**Dependencies:** ICP schema + knowledge base (for later stages), but discovery itself is independent of RAG.

**Fallback if behind:** Ship with `USE_SEEDED_LEADS=true` as the default and treat live search as a stretch goal attempted only after core pipeline is proven end-to-end.

---

## Hours 12–16: Deep Research, Qualification, Lead Scoring

**Deliverables**
- `deepResearch.node.ts`: for each "Potential" lead, gather 2-4 evidence items (Tavily site/news summary, and — only if that summary is too thin — a gated Playwright scrape of the homepage/about page, plus a plausible tech/operational pain point) → persist to `researchEvidence`.
- `qualification.node.ts`: Claude (heavy model) call combining ICP + evidence + NexaFlow's ICP/negative-ICP tables (dossier pages 11-12) → outputs `{ score: 0-100, rationale }`.
- Threshold logic (e.g., ≥60 → Qualified, else → Not Qualified with stated reason) implemented in `qualification.actions.ts`.
- Lead detail page shows evidence list + score + rationale text.

**Done looks like:** Every "Potential" lead resolves to either "Qualified" (with a percentage badge like the dossier's own example format, "ABC Logistics — 92% Potential Lead") or "Not Qualified" (with an explicit reason), and clicking into the lead shows the evidence that produced the score.

**Key technical challenges:** Getting the qualification prompt to actually *use* the dossier's negative-ICP signals (no operational owner, no budget, "fully autonomous AI" expectation) rather than just restating company size/location — write 2-3 few-shot examples into the prompt directly from dossier pages 11-12.

**Dependencies:** Requires discovery output (Hours 8-12) and RAG retrieval (Hours 4-8) for qualification to reference NexaFlow's own ICP definition, not just the user's ICP form.

**Fallback if behind:** Reduce evidence gathering to a single synthesized summary per lead instead of 2-4 separate items; keep the score + rationale requirement intact since that's explicitly judged.

---

## Hours 16–20: Service Matching, Decision-Maker Identification

**Deliverables**
- `serviceMatch.node.ts`: RAG query against the service portfolio (dossier section 4) + lead's problem signals → returns one matched service key + rationale + cited chunk IDs. Guardrail: reject/re-prompt if the returned service isn't one of the 8 catalog offers.
- `decisionMaker.node.ts`: given matched service, map to relevant buyer persona (dossier section 12 table) → role prioritization (e.g., WhatsApp Assistant match → Head of Support / COO first, not CFO), then attempt Apollo/Hunter contact enrichment for a real name + verified email; if no enrichment key is configured or no match is found, fall back to a role-only inferred contact clearly labeled as such.
- Contacts persisted with `relevanceRank` and a `source` field (`enriched` | `inferred`) so the UI can show provenance honestly.

**Done looks like:** A qualified lead shows exactly one matched service (never an invented one) with a rationale sentence, and 1-3 ranked contacts with roles that sensibly match that service per the dossier's persona table.

**Key technical challenges:** Apollo/Hunter free tiers won't have real people-data for fictional demo companies (MetroCart, HarborHomes, etc. don't exist), so enrichment will mostly miss for the seeded-lead demo path — that's expected, not a bug. For seeded leads, `source: 'inferred'` is the honest and correct outcome; enrichment is worth wiring for the *live-search* leg of the demo (real companies) where it can actually return something. Either way, label provenance clearly rather than claiming verified identity, consistent with the dossier's "avoid inventing capabilities" principle.

**Dependencies:** Requires qualification output + RAG (service catalog + persona table chunks).

**Fallback if behind:** Skip enrichment API calls entirely and hardcode a role-priority lookup table (service → ordered list of target roles) instead of a full contact-discovery agent call; still satisfies "prioritize the people most relevant to the actual service."

---

## Hours 20–24: Personalized Outreach Generation, Email Sending

**Deliverables**
- `outreach.node.ts`: Claude drafts subject + body referencing only evidence/RAG-cited facts, tailored to the top-ranked contact's role (dossier section 12's "what resonates" column as prompt guidance).
- Guardrail check (`lib/guardrails.ts`): every factual claim in the draft must map to a citation ID; regenerate once if it fails.
- Meeting/booking link generation (Cal.com or deterministic placeholder) embedded in the email.
- `approveAndSendOutreach` action → Resend send → `outreachEmails` row persisted with full metadata (contact, role, score, service, message, evidence, timestamp) → lead moves to "Contacted."

**Done looks like:** For at least 2 qualified leads, a real (or logged) email is sent with visibly personalized content that differs meaningfully between a CTO-facing and a Head-of-Support-facing draft, and the pipeline board shows "Contacted."

**Key technical challenges:** Preventing generic-sounding boilerplate — explicitly prompt with dossier's persona "what resonates" language and the lead's specific evidence summary, not just company name substitution.

**Dependencies:** Requires service matching + decision-maker output.

**Fallback if behind:** Auto-send without a human-approval UI step (approval UI is a nice-to-have; the send action itself is required).

---

## Hours 24–28: Response Classification, Follow-up Logic

**Deliverables**
- Inbound webhook (`/api/webhooks/email-inbound`) → `ingestInboundResponse` action → `responseClassify.node.ts` (Claude Haiku, 8-category classification from challenge section 11).
- A simple "Simulate Reply" dev tool in the UI (textarea → posts to the same ingestion action) so the demo doesn't depend on a real person replying live.
- `followUpGraph`: Inngest scheduled function checks `contacted` leads with `sentAt < now() - 3 days` and no response → generates and sends Email #2, logs as sequence #2.
- Classification result updates pipeline stage per the mapping (positive/meeting → Interested; not interested → Not Interested; objection/question → stays Contacted with a flagged reply for admin review).

**Done looks like:** Typing a reply into "Simulate Reply" correctly classifies into one of the 8 categories and visibly moves the pipeline card; a lead artificially aged past 3 days (via a dev "fast-forward" button or seeded timestamp) triggers Email #2 automatically.

**Key technical challenges:** Making the 3-day wait demoable within a 90-second video — build a dev-only "force follow-up now" trigger that bypasses the cron wait for recording purposes, while the real cron logic still exists and is shown in the code-explanation video.

**Dependencies:** Requires outreach (Hours 20-24) for `outreachEmailId` linkage.

**Fallback if behind:** Skip the real inbound-email webhook entirely and rely solely on the "Simulate Reply" UI for both demo and grading — this still satisfies the requirement since classification logic is what's judged, not the webhook plumbing.

---

## Hours 28–32: Meeting Scheduling, Admin Notifications (incl. WhatsApp)

**Deliverables**
- `meeting.node.ts` / `finalizeMeeting` action: triggered when classification = "meeting_requested" or "positive_interested" + a time is confirmed (simple UI: pick a slot) → creates `meetings` row with link + fixed time.
- Twilio WhatsApp Sandbox integration: on meeting finalized, send admin a WhatsApp message with company/contact/time.
- `sendMeetingReminder` cron (every 5 min, checks `scheduledAt - now() <= 30min` and `reminderSentAt IS NULL`) → sends WhatsApp reminder including briefing (problem, matched service, objections/questions from `responses`, key discussion points synthesized by Claude).
- Pipeline moves to "Meeting Scheduled."

**Done looks like:** Finalizing a meeting immediately produces a WhatsApp message (visible in the demo phone/sandbox) and a dev "force reminder now" trigger demonstrates the 30-minute briefing message with correct content pulled from that specific lead's history.

**Key technical challenges:** Twilio sandbox requires the admin's number to have joined the sandbox beforehand (one-time `join <code>` message) — do this well before demo day, not during setup.

**Dependencies:** Requires response classification (Hours 24-28) and full evidence/objection history (long-term memory) for the briefing content.

**Fallback if behind:** Replace WhatsApp with an email-to-admin notification (same content, different channel) — still satisfies "admin automation," loses only the WhatsApp extra-credit points.

---

## Hours 32–36: Sales Pipeline UI, Memory Integration, Testing, Deployment

**Deliverables**
- Kanban board polish: all 8+ stages, live-updating via polling, click-through to lead detail with full timeline (research → score → service → contacts → emails → responses → meeting).
- Long-term memory verification: every state transition confirmed to write a `longTermMemory` event row; lead detail's timeline renders directly from that event log.
- Short-term memory verification: LangGraph run state resumable from `short_term_memory` snapshots (kill and re-trigger a job mid-graph to confirm no data loss).
- Full end-to-end smoke test on production Vercel deployment using at least 2 seeded leads, from PDF upload through meeting reminder.
- Record Live Demo Video (≤1.5 min) and Code Explanation Video (≤1 min).
- Push final code to GitHub with `.env.example` included; write README with setup steps.

**Done looks like:** A single unattended run-through — upload PDF → ICP → find leads → auto-progress through qualification/outreach/response/meeting for at least one lead — completes without manual DB edits, and both videos are recorded and uploaded.

**Key technical challenges:** Time pressure to *not* start new features this late — this phase is explicitly test-and-record, not build. Resist scope creep on the analytics/WhatsApp-to-prospect nice-to-haves if the core loop isn't rock solid yet.

**Dependencies:** Everything above.

**Fallback if behind:** If end-to-end automation is flaky, script the demo as a guided walkthrough (admin clicks "next step" buttons visibly) rather than fully autonomous background execution — judges are told to evaluate "whether the required workflow actually works," which a manually-stepped-but-correct pipeline still satisfies, and is far safer than a live automated run failing on camera.

---

## Extra Features Build Block (attempt only after core loop is proven end-to-end)

The three official extras are not separate hours bolted onto the 36 — they're small additions layered into existing phases, plus one dedicated block if the core finishes early. Sequenced by effort:

**1. Dynamic meeting link generation — ~30 min, slot into Hours 20–24**
`calendar/cal.ts` already calls the Cal.com API per-send; the only change is removing any link-caching/reuse logic so `finalizeMeeting` and every `outreachEmails` row get their own fresh link instead of one static placeholder. Verify by sending two outreach emails to the same lead's follow-up sequence and confirming the links differ.

**2. WhatsApp prospect bot — ~3-4 hrs, own block after Hour 24 (steal from the self-chosen extras list, not from core hours)**
- Reuse the Meta WhatsApp Cloud API webhook/verify-token setup pattern from ShelfWatch (`/api/webhooks/whatsapp/route.ts` already scaffolded from Hours 0-4).
- `whatsappOutreach.node.ts`: same personalized draft as `outreach.node.ts`, sent via WhatsApp template message instead of email — only triggered when deep research surfaced a WhatsApp/phone number for the prospect.
- Inbound replies land on the existing `responseClassify.node.ts` (schema already supports `channel: 'whatsapp'` — no DB migration needed).
- **Do this only after email outreach + response classification (Hours 20-28) are fully working** — WhatsApp reuses that logic, it doesn't replace it, so building it first would be building on an unproven foundation.
- Demo-safe fallback: if a lead has no WhatsApp number in evidence, the pipeline silently continues with email-only — never let a missing number block the graph.

**3. Deployed website — treat as non-negotiable, not extra-credit-optional**
Already scheduled in Hours 32-36, but flagged here again because it's explicitly one of the three official extras (15% weight) — skipping it isn't just losing a nice-to-have, it's leaving scored points on the table for zero build effort beyond `vercel deploy`. Deploy early (end of Hour 8, after schema + auth are stable) and redeploy incrementally rather than doing a single risky deploy at Hour 35.

**If ahead of schedule after Hour 28:** pick from the self-chosen extras list (PRD section 3.1) in this order — admin approval UI, pipeline funnel chart, evidence/citation viewer, objection auto-reply, multi-lead batch run.



| Risk | Phase most exposed | Mitigation baked into plan |
|---|---|---|
| Live web search flaky/rate-limited | 8-12 | Seeded lead fallback is the default, not an afterthought |
| Vercel function timeouts mid-pipeline | 20-28 | Inngest background jobs from Hour 0 architecture, not retrofitted |
| WhatsApp sandbox not joined in time | 28-32 | Join sandbox during Hours 0-4 setup, not Hour 28 |
| Outreach emails feel generic/hallucinated | 20-24 | Guardrail citation-check node built alongside the outreach node, not after |
| Demo depends on real-time human reply | 24-28 | "Simulate Reply" dev tool built as a first-class feature, not a hack |
| Judges can't see reasoning, only final state | All phases | Every agent node persists a human-readable rationale string, surfaced in UI from Hour 12 onward |
| Enrichment APIs (Apollo/Hunter) return nothing for fictional seeded companies | 16-20 | Treated as expected behavior, not a failure — `source: 'inferred'` fallback is itself demo-worthy as evidence of "avoid inventing capabilities" |
| PyMuPDF extraction step doesn't run cleanly in the Vercel Node runtime | 4-8 | Keep it as an isolated Inngest/Python-callable step from the start, not embedded directly in a Next.js API route, so it can be swapped for a microservice call without touching the rest of the pipeline |
