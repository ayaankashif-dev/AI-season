# NexaFlow — Autonomous AI Sales Agent

Given a company knowledge base and an Ideal Customer Profile, NexaFlow runs the
full sales lifecycle without a human writing an email by hand:

```
RAG → ICP → Lead Discovery → Cheap Filter → Deep Research → Qualification
   → Service Matching → Decision-Maker ID → Personalized Outreach
   → Response Classification → Follow-Up → Meeting → Admin Alert
```

Stack: Next.js 14 (App Router, TS) · Tailwind + shadcn/ui · Zustand · Postgres +
Drizzle · Supabase Auth · Gemini API · LangGraph · Pinecone · Inngest · Vercel.

## Setup

```bash
pnpm install
cp .env.example .env.local   # fill in DATABASE_URL at minimum
pnpm db:push                 # create tables in Supabase Postgres
pnpm dev                     # http://localhost:3000/pipeline
```

Only `DATABASE_URL` is required to boot. Every other integration degrades to a
seeded or mocked path when its key is absent, so the demo never depends on a
live third-party API.

Use Supabase's **pooled** connection string (port 6543) — the direct string
(5432) exhausts connections under serverless.

## Scripts

| Command           | What it does                              |
| ----------------- | ----------------------------------------- |
| `pnpm dev`        | Dev server                                |
| `pnpm build`      | Production build                          |
| `pnpm typecheck`  | `tsc --noEmit`                            |
| `pnpm db:generate`| Generate migration SQL from the schema    |
| `pnpm db:push`    | Apply the schema to the database          |
| `pnpm db:studio`  | Drizzle Studio table browser              |
| `pnpm test:resumability` | Verifies short-term-memory snapshot/resume against a real DB |
| `pnpm test:smoke` | Full pipeline smoke test (PDF → meeting reminder → follow-up) against a real DB |
| `pnpm cleanup:smoke-test` | Deletes all data created by `pnpm test:smoke` |

## Auth

Single-tenant, one admin. With Supabase configured, its session is used;
otherwise `ADMIN_MODE=true` grants access with no login screen. Auth is not a
judged requirement and must never block the pipeline.

## WhatsApp admin alerts (Twilio Sandbox)

Do this once, before you need a demo to work — a missing sandbox join looks
identical to a config bug (Twilio's API reports success even though nothing
arrives):

1. From the phone that owns `ADMIN_WHATSAPP_NUMBER`, open WhatsApp and send
   `join <your-sandbox-code>` to the Twilio sandbox number.
2. Find your code at console.twilio.com → Messaging → Try it out → Send a
   WhatsApp message.
3. Fill in `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`,
   `ADMIN_WHATSAPP_NUMBER` in `.env.local`.

Without a completed join (or without Twilio configured at all), admin alerts
fall back to email automatically — set `ADMIN_EMAIL` so that path also works.

## Health check

`GET /api/health` verifies Postgres connectivity from the serverless runtime and
reports which integrations have keys configured. Hit it right after every deploy
— pooled connection strings behave differently on Vercel than locally.

## Routes

| Route                            | Purpose                                    |
| -------------------------------- | ------------------------------------------ |
| `/pipeline`                      | Kanban board across all 11 stages          |
| `/onboarding`                    | PDF upload / paste text → RAG ingestion    |
| `/icp`                           | ICP form → lead discovery trigger          |
| `/api/webhooks/email-inbound`    | Resend inbound reply webhook               |
| `/api/webhooks/whatsapp`         | WhatsApp verification + inbound messages   |
| `/api/cron/follow-up`            | Hourly 3-day-silence follow-up sweep       |
| `/api/cron/meeting-reminder`     | 5-minute 30-min-before reminder sweep      |
| `/api/inngest`                   | Inngest function endpoint (durable jobs)   |
| `/api/health`                    | Deploy smoke test                          |

Cron routes accept `Authorization: Bearer $CRON_SECRET`. When `CRON_SECRET` is
unset they stay open for local dev.

## Deployment

Cron schedules live in `vercel.json`. Checklist, in order:

1. **Env vars.** Set every `.env.example` key in the Vercel project (Production
   + Preview). `DATABASE_URL` must be the **pooled** Supabase connection
   string (`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`)
   — the direct `db.<ref>.supabase.co:5432` host is IPv6-only and Vercel's
   serverless runtime can't reach it. If your password contains `$`, `@`,
   `:`, or `/`, percent-encode it in the URL (`$` → `%24`, etc.) or the
   connection string won't parse correctly.
2. **`INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY`** — required for the
   follow-up and meeting-reminder cron sweeps to actually run in production
   (create an app at inngest.com, point it at
   `https://<your-domain>/api/inngest`). Without these, `/api/cron/*` will
   return a clear `{ok:false}` error rather than crash — but the sweeps
   won't fire, so nothing will silently look broken, it just won't run on
   schedule until configured.
3. **`CRON_SECRET`** — set this in production (it's intentionally left open
   in local dev). Vercel Cron sends it automatically as
   `Authorization: Bearer $CRON_SECRET`.
4. Since the Supabase project's schema is already pushed (this session ran
   `pnpm db:push` against it directly), you don't need to re-run migrations
   post-deploy unless the schema changes again.
5. After deploying, hit `/api/health` — confirms Postgres connectivity from
   the actual serverless runtime (pooled connections behave differently
   there than locally) and shows which integrations have keys configured.
6. Register real webhook URLs with providers once the domain is live:
   Resend inbound → `https://<domain>/api/webhooks/email-inbound`, Twilio
   WhatsApp sandbox join (see the section above), Meta WhatsApp verify token
   → `https://<domain>/api/webhooks/whatsapp`.
7. Do one more full click-through on the live URL: PDF upload → ICP → find
   leads → qualify → outreach → simulate reply → finalize meeting → forced
   reminder. `pnpm test:smoke` also works unchanged against the production
   Supabase DB from your machine if you want a scripted pass first — just
   remember to `pnpm cleanup:smoke-test` afterward so demo data doesn't show
   up on the live board.
