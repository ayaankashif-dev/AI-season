# NexaFlow — Autonomous AI Sales Agent

Given a company knowledge base and an Ideal Customer Profile, NexaFlow runs the
full sales lifecycle without a human writing an email by hand:

```
RAG → ICP → Lead Discovery → Cheap Filter → Deep Research → Qualification
   → Service Matching → Decision-Maker ID → Personalized Outreach
   → Response Classification → Follow-Up → Meeting → Admin Alert
```

## Repository layout

Two independently deployable applications. They share no code and no package —
each installs and builds on its own.

```
backend/     Express + TypeScript API  →  deploys to Railway
frontend/    Next.js 14 App Router     →  deploys to Vercel
```

```
Browser ──► Vercel (frontend)                    Railway (backend)
              ├─ RSC pages ─────── Bearer ─────► /api/* ──► Postgres
              ├─ /api/backend/*  (session-gated proxy)     Gemini / Pinecone
                                                            Resend / Twilio / Cal.com
```

Everything that holds a secret or touches a third party lives in `backend/`.
The frontend's environment holds only the backend URL, the shared service
token, the cron secret, and optional Supabase Auth keys.

### backend/

| Path              | What's in it                                                |
| ----------------- | ----------------------------------------------------------- |
| `src/server.ts`   | Express app: route mounting, CORS, Inngest handler           |
| `src/routes/`     | REST endpoints (one module per domain)                       |
| `src/modules/`    | Domain logic — formerly the Next.js Server Actions           |
| `src/agents/`     | Pipeline agent nodes (discovery, qualification, outreach, …) |
| `src/services/`   | Postgres/Drizzle, RAG, email, WhatsApp, calendar, LLM client |
| `src/lib/`        | env, guardrails, memory, Inngest client, reply routing       |
| `src/inngest/`    | Durable sweep functions                                      |
| `drizzle/`        | Migrations                                                   |
| `scripts/`        | Smoke tests, RAG verification, fixtures                      |

### frontend/

| Path                       | What's in it                                    |
| -------------------------- | ----------------------------------------------- |
| `src/app/`                 | Pages and route handlers                        |
| `src/components/`          | UI components                                   |
| `src/stores/`              | Zustand state                                   |
| `src/lib/api/server.ts`    | Backend reads for Server Components             |
| `src/lib/api/client.ts`    | Backend mutations/polls for Client Components   |
| `src/lib/types.ts`         | Hand-maintained wire types mirroring the schema |

Stack: Next.js 14 (App Router, TS) · Tailwind + shadcn/ui · Zustand · Express ·
Postgres + Drizzle · Supabase Auth · Gemini API · Pinecone · Inngest.

## How the two halves talk

The frontend has no database driver and no third-party SDKs. Every read and
write is an HTTP call to the backend, authenticated with a shared service
token (`INTERNAL_API_TOKEN`) that must be identical on both sides.

- **Server Components** call the backend directly through
  `src/lib/api/server.ts`, attaching the token server-side.
- **Client Components** call `src/lib/api/client.ts`, which hits the
  same-origin proxy at `/api/backend/*`. That route checks the admin session
  first, then forwards with the token — so the token never reaches the browser
  and the proxy isn't an open relay.
- **Scheduled sweeps** (hourly follow-up, 5-minute meeting reminder) run on
  Inngest's own cron scheduler, registered directly on the backend's Inngest
  functions — not Vercel Cron. Vercel Hobby caps cron at once/day, too coarse
  for a 5-minute reminder sweep, and Inngest's scheduler isn't tied to either
  deployment's plan tier. `/api/cron/*` on the backend still exists as a
  manual/on-demand trigger, gated by `CRON_SECRET`.

Because responses cross a JSON boundary, every timestamp arrives as an ISO
**string**, not a `Date`. `frontend/src/lib/types.ts` reflects that and is
maintained by hand — when `backend/src/services/db/schema.ts` changes, update
it too. Nothing catches that drift at build time.

## Local development

Two terminals. Backend first — the frontend's pages fail to render without it.

```bash
cd backend
pnpm install
cp .env.example .env.local    # fill in DATABASE_URL and INTERNAL_API_TOKEN
pnpm db:push                  # create tables in Supabase Postgres
pnpm dev                      # http://localhost:8080
```

```bash
cd frontend
pnpm install
cp .env.example .env.local    # BACKEND_URL=http://localhost:8080, same INTERNAL_API_TOKEN
pnpm dev                      # http://localhost:3000/pipeline
```

Only `DATABASE_URL` is required for the backend to boot. Every other
integration degrades to a seeded or mocked path when its key is absent, so the
demo never depends on a live third-party API.

Use Supabase's **pooled** connection string (port 6543).

## Scripts

Backend (`cd backend`):

| Command                   | What it does                                                                   |
| ------------------------- | ------------------------------------------------------------------------------ |
| `pnpm dev`                | API with watch reload                                                          |
| `pnpm start`              | API, production mode (Railway's start command)                                  |
| `pnpm typecheck`          | `tsc --noEmit`                                                                  |
| `pnpm db:generate`        | Generate migration SQL from the schema                                          |
| `pnpm db:push`            | Apply the schema to the database                                                |
| `pnpm db:studio`          | Drizzle Studio table browser                                                    |
| `pnpm test:resumability`  | Verifies short-term-memory snapshot/resume against a real DB                    |
| `pnpm test:smoke`         | Full pipeline smoke test (PDF → meeting reminder → follow-up) against a real DB |
| `pnpm cleanup:smoke-test` | Deletes all data created by `pnpm test:smoke`                                   |

Frontend (`cd frontend`): `pnpm dev`, `pnpm build`, `pnpm start`, `pnpm lint`,
`pnpm typecheck`.

The smoke tests call the backend modules directly, in-process — they don't go
through HTTP, so they work the same as before the split.

## Auth

Single-tenant, one admin, and it lives entirely on the frontend. With Supabase
configured, its session is used; otherwise `ADMIN_MODE=true` grants access with
no login screen. The backend doesn't know about admin sessions at all — it
authenticates callers by service token.

## WhatsApp setup

Three interchangeable providers behind one interface
(`src/services/whatsapp/index.ts`). `WHATSAPP_PROVIDER` pins the choice;
leaving it empty auto-detects from whichever credentials exist, preferring
Meta, then Twilio, then OpenWA. With none configured, sends become logged
no-ops and admin alerts fall back to email — set `ADMIN_EMAIL` so that path
works.

| | Meta Cloud API | Twilio Sandbox | OpenWA |
|---|---|---|---|
| Sends from | Meta's number | Twilio's sandbox number | **your own WhatsApp account** |
| Extra infra | none | none | second Railway service + volume |
| Ban risk | none (official API) | none (official API) | **real** — unofficial automation |
| Setup time | ~10 min | ~5 min | ~30 min + QR scan |

PRD line 270 evaluated unofficial WhatsApp-Web-session libraries (Baileys,
open-wa, venom, whatsapp-web.js) and rejected them as "too fragile to demo
reliably." **Option C below uses exactly that category of library** — it's
included because you asked for it specifically, with the ban-risk tradeoff
made explicit rather than hidden. Options A and B remain the lower-risk
default; reach for C only when sending from a real WhatsApp account you own
matters more than avoiding that risk.

### Option A — Meta WhatsApp Cloud API (recommended)

First-party, free tier, no Twilio account, and it runs on the existing Railway
container with no extra dependencies.

1. developers.facebook.com → Create App → type **Business** → add the
   **WhatsApp** product. A test sender number is issued immediately; no
   business verification.
2. Copy the **Phone number ID** (not the phone number) →
   `META_WHATSAPP_PHONE_NUMBER_ID`.
3. Generate an access token → `META_WHATSAPP_ACCESS_TOKEN`. The 24-hour dev
   token is fine for a demo; a System User token doesn't expire.
4. Add `ADMIN_WHATSAPP_NUMBER` under **To** as a verified test recipient —
   Meta sends it a confirmation code. Up to 5 recipients on a test number.
5. App Settings → Basic → **App Secret** → `META_APP_SECRET`, so the inbound
   webhook can verify `X-Hub-Signature-256`.
6. WhatsApp → Configuration → Callback URL
   `https://<backend>/api/webhooks/whatsapp`, verify token =
   `WHATSAPP_VERIFY_TOKEN`, and subscribe to the **messages** field.

**The constraint that bites:** Meta only delivers free-form text inside a
24-hour window that opens when the recipient messages *you*. Send any message
to the test number from your phone before expecting alerts. Outside the window
the API returns error 131047 and the alert falls back to email with identical
content.

### Option B — Twilio WhatsApp Sandbox

Do the join before demo day — a missing join looks identical to a config bug,
because Twilio's API reports success even though nothing arrives:

1. From the phone that owns `ADMIN_WHATSAPP_NUMBER`, send
   `join <your-sandbox-code>` to the Twilio sandbox number.
2. Find the code at console.twilio.com → Messaging → Try it out → Send a
   WhatsApp message.
3. Fill in `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`.
4. Sandbox settings → "WHEN A MESSAGE COMES IN" →
   `https://<backend>/api/webhooks/whatsapp`.

Every prospect number you message needs its own join, so in a demo the
"prospect" is a second phone you control.

### Option C — OpenWA (self-hosted, your own WhatsApp account)

[github.com/rmyndharis/OpenWA](https://github.com/rmyndharis/OpenWA) — a
self-hosted WhatsApp API gateway (NestJS, MIT licensed). Not an npm package
this repo imports; it's a **separate deployed service** with its own
Chromium and a persistent WhatsApp session, which is why it's a second
Railway service rather than a file in `backend/src/services/whatsapp/`. This
backend talks to it over plain `fetch`, the same shape as the Meta client.

**Read this before anything else:** OpenWA drives a real, logged-in WhatsApp
Web session. WhatsApp's anti-abuse systems can restrict or ban a number doing
this — it's a non-zero, real risk, not a hypothetical. Use a number you're
prepared to lose, not your everyday personal one. Leave the gateway's own
send-pacing / warm-up enabled rather than disabling it for a faster demo —
the default cold-start cap (5 messages on day one) is that safety mechanism
working, not a bug; a batch send will hit `429 SEND_PACING_LIMITED` until the
number is warmed up.

**Deploy the gateway (separate Railway service, not this repo's `backend/`):**

1. Fork `rmyndharis/OpenWA` on GitHub — deploy from your fork, not upstream
   directly, so an unrelated push there can't auto-redeploy your live
   session.
2. New Railway service from the fork. Dockerfile builder (the repo's own
   Dockerfile handles Chromium), healthcheck `/api/health/ready`,
   `numReplicas: 1` (mandatory — the Chromium session profile is
   single-writer), ≥1 GB memory.
3. **Mount a volume at `/app/data`.** It holds the WhatsApp session (so a
   redeploy doesn't force re-scanning the QR code) and the SQLite DB that
   stores API keys and registered webhooks. Losing it means re-pairing and
   re-registering the webhook from scratch — back it up.
4. Env on the gateway: `API_MASTER_KEY` (a strong secret — becomes the seed
   admin key), `AUTO_START_SESSIONS=true` (**critical**; default is `false`,
   meaning the session won't resume after a redeploy without it),
   `ENGINE_TYPE=whatsapp-web.js` (lower ban risk than the Baileys
   alternative), `RESOLVE_LID_TO_PHONE=true` (without this, replies from
   WhatsApp's newer privacy-id senders are silently dropped),
   `SEND_PACING_ENABLED=true`.

**Pair the WhatsApp account (one-time, needs your phone in hand):**

1. Open the gateway's own dashboard at its root URL and sign in with
   `API_MASTER_KEY`.
2. Create a session named to match `OPENWA_SESSION_ID` (default `nexaflow`),
   then start it.
3. Scan the QR code shown in the dashboard from the dedicated phone: WhatsApp
   → Settings → Linked devices → Link a device. Wait for the session status
   to reach `ready`.
4. Mint a scoped API key: `POST /api/auth/api-keys` with role `operator` and
   `allowedSessions: ["nexaflow"]` — a scoped key, not the master key, is
   what goes in `OPENWA_API_KEY`, so a leaked backend credential can't touch
   other sessions or mint further keys.
5. Register the inbound webhook:
   ```
   POST /api/sessions/nexaflow/webhooks
   { "url": "https://<backend>/api/webhooks/whatsapp",
     "events": ["message.received"],
     "secret": "<a generated secret>",
     "filters": { "conditions": [{ "field": "isGroup", "operator": "equals", "value": false }] } }
   ```
   The `secret` is write-only and can't be read back from the gateway later —
   put the same value in `OPENWA_WEBHOOK_SECRET` the moment you set it.

**Configure this backend:** fill in `OPENWA_BASE_URL`, `OPENWA_API_KEY`,
`OPENWA_SESSION_ID`, `OPENWA_WEBHOOK_SECRET` per `.env.example`, and either
set `WHATSAPP_PROVIDER=openwa` or leave both Meta and Twilio unconfigured so
auto-detection picks it up.

`GET /api/whatsapp/gateway-status` (token-guarded) proxies the gateway's own
session state — useful because an OpenWA send can start failing for reasons
invisible to this backend (phone offline, device unlinked, WhatsApp
restricted the account); today the only symptom otherwise would be sends
returning a generic "session not ready" error.

## WhatsApp prospect outreach

A second, separate channel from the admin alerts above: it messages the
*prospect*, not you. It goes through whichever provider `WHATSAPP_PROVIDER`
resolves to (`src/services/whatsapp/index.ts`) — nothing extra to configure
for sending beyond the provider setup above.

**Sending.** On a lead detail page, the WhatsApp panel lists the decision-makers
found for that lead. Contact enrichment almost never returns mobile numbers, so
you enter one by hand (international format, e.g. `+15551234567`), then
**Draft WhatsApp Message** → review → **Approve & Send**. Same
grounded-claims guardrail as email, in a WhatsApp register: under ~500
characters, one question, booking link and a `Reply STOP` line appended at send
time. Nothing is sent without that approval click.

Per-provider reachability constraints still apply to the *prospect's* phone,
not just the admin's: Meta's 24-hour window, Twilio's sandbox join, or —
for OpenWA — nothing extra, since it's a real WhatsApp account messaging
another real number, but subject to the gateway's own send-pacing limits.
With no provider configured at all, sends are logged instead and the panel
says so.

**Receiving.** Point the active provider's inbound webhook at
`POST <backend>/api/webhooks/whatsapp` — see the per-provider setup steps
above (Meta's Callback URL, Twilio's sandbox "WHEN A MESSAGE COMES IN", or
OpenWA's `POST /api/sessions/{id}/webhooks`). Inbound messages are matched to
a lead by sender number, then run through the same classifier and stage
mapping email replies use — they show up in the engagement timeline with a
📱. A bare `STOP` short-circuits classification and moves the lead to
`do_not_contact`, which blocks the follow-up cron and both send paths.

Requests are rejected unless the active provider's signature validates:
Meta's `X-Hub-Signature-256` against `META_APP_SECRET`, Twilio's
`X-Twilio-Signature` against `TWILIO_AUTH_TOKEN`, or OpenWA's
`X-OpenWA-Signature` against `OPENWA_WEBHOOK_SECRET`. With that secret unset
the endpoint accepts unsigned POSTs and logs a warning on every request —
`GET /health` reports this as `whatsappInboundSignatureVerified: false`.

## Health checks

- `GET <backend>/health` — Postgres connectivity from Railway plus which
  integrations have keys configured. This is also Railway's healthcheck path.
- `GET <frontend>/api/health` — proves the Vercel deployment can reach the
  backend with its token, and echoes the backend's own report. One request
  tells you whether the split deployment is wired up end to end.

## Routes

Backend (Railway):

| Route                                | Auth          | Purpose                                  |
| ------------------------------------ | ------------- | ---------------------------------------- |
| `/health`                            | none          | Deploy smoke test                        |
| `/api/knowledge/*`                   | service token | RAG ingestion + retrieval probe          |
| `/api/icps`                          | service token | ICP CRUD                                 |
| `/api/leads/*`                       | service token | Discovery jobs, pipeline cards, detail   |
| `/api/qualification/*`               | service token | Research + qualification jobs            |
| `/api/outreach/*`                    | service token | Draft, review, send (email)              |
| `/api/whatsapp/*`                    | service token | Prospect WhatsApp: number, draft, send   |
| `/api/responses`                     | service token | Reply classification                     |
| `/api/meetings/*`                    | service token | Scheduling + reminders                   |
| `/api/follow-up/*`                   | service token | Follow-up eligibility + forced send      |
| `/api/memory/timeline/:leadId`       | service token | Long-term memory event log               |
| `/api/cron/follow-up`                | `CRON_SECRET` | Manual/on-demand trigger for the sweep below |
| `/api/cron/meeting-reminder`         | `CRON_SECRET` | Manual/on-demand trigger for the sweep below |
| `/api/inngest`                       | Inngest sig   | Durable job endpoint — also runs the hourly follow-up and 5-minute meeting-reminder crons on Inngest's own scheduler |
| `/api/webhooks/email-inbound`        | provider      | Resend inbound reply webhook             |
| `/api/webhooks/whatsapp`             | provider sig  | WhatsApp verification + inbound messages |

Frontend (Vercel):

| Route                        | Purpose                                          |
| ---------------------------- | ------------------------------------------------ |
| `/pipeline`                  | Kanban board across all 11 stages                |
| `/onboarding`                | PDF upload / paste text → RAG ingestion          |
| `/icp`                       | ICP form → lead discovery trigger                |
| `/leads/[id]`                | Lead detail: timeline, outreach, meeting         |
| `/api/backend/*`             | Session-gated proxy to the backend               |
| `/api/health`                | Deploy smoke test                                |

## Deployment

Deploy the backend first — the frontend needs its URL.

### 1. Backend → Railway

1. New project → Deploy from GitHub repo → set **Root Directory** to `backend`.
   `railway.json` supplies the start command and the `/health` healthcheck;
   Nixpacks handles the build. (A `Dockerfile` is included if you'd rather
   switch the builder.)
2. Set every key from `backend/.env.example` as a Railway variable.
   `DATABASE_URL` must be the **pooled** Supabase string
   (`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`).
   If your password contains `$`, `@`, `:`, or `/`, percent-encode it (`$` →
   `%24`) or the connection string won't parse.
3. Generate `INTERNAL_API_TOKEN` (`openssl rand -hex 32`) and set it here. The
   frontend needs the identical value. **Leaving it empty leaves the API
   unauthenticated** — the service logs a warning at startup and `/health`
   reports `auth.serviceTokenRequired: false`.
4. Set `CRON_SECRET` to a value you'll also set on Vercel.
5. Generate a public domain, then hit `https://<backend>/health`. Expect
   `{"ok":true,"database":{"ok":true}}`.

### 2. Frontend → Vercel

1. Import the repo → set **Root Directory** to `frontend`. `vercel.json`
   carries the cron schedules.
2. Set `BACKEND_URL` to the Railway domain (no trailing slash), plus the same
   `INTERNAL_API_TOKEN` and `CRON_SECRET`, and the Supabase/admin keys from
   `frontend/.env.example`. Note `INTERNAL_API_TOKEN` is deliberately **not**
   `NEXT_PUBLIC_` prefixed — it must never reach the browser.
3. Deploy, then hit `https://<frontend>/api/health`. Expect `ok: true` with the
   backend's report nested inside.

### 3. Wire up the integrations

1. **Inngest** — create an app at inngest.com pointing at
   `https://<backend>/api/inngest`, then set `INNGEST_EVENT_KEY` and
   `INNGEST_SIGNING_KEY` on Railway. Without them the cron endpoints return a
   clear `{ok:false}` rather than crashing, but the sweeps won't fire.
2. **Resend inbound** → `https://<backend>/api/webhooks/email-inbound`.
3. **Meta WhatsApp verify token** → `https://<backend>/api/webhooks/whatsapp`.
4. **Twilio WhatsApp sandbox join** — see the section above.
5. Set `CORS_ORIGINS` on Railway to your Vercel domain if you ever need
   browser-direct calls. Normal operation doesn't: the browser only ever talks
   to Vercel.

### 4. Verify

Click through the live URL end to end: PDF upload → ICP → find leads → qualify
→ outreach → simulate reply → finalize meeting → forced reminder.
`cd backend && pnpm test:smoke` also runs against the production database from
your machine if you want a scripted pass first — remember
`pnpm cleanup:smoke-test` afterward so demo data doesn't show up on the live
board.

### Notes on the split

- **Discovery and qualification job state is in-process** (a `Map` in
  `src/modules/`). Railway runs a single replica (`numReplicas: 1` in
  `railway.json`) so polling always reaches the instance that owns the job. If
  you scale out, move that state to Redis or a table first.
- **Long-running pipelines are no longer bound by a serverless timeout** —
  Railway keeps the process alive, which is a real improvement over running
  these sweeps inside Vercel functions.
