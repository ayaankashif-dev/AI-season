import express from "express";
import cors from "cors";
import { serve as serveInngest } from "inngest/express";

import { env } from "@/lib/env";
import { inngest } from "@/lib/inngest";
import { functions } from "@/inngest/functions";
import { errorHandler, requireServiceToken } from "@/http/middleware";

import { cronRouter } from "@/routes/cron.routes";
import { followUpRouter } from "@/routes/followUp.routes";
import { healthRouter } from "@/routes/health.routes";
import { icpRouter } from "@/routes/icp.routes";
import { knowledgeRouter } from "@/routes/knowledge.routes";
import { leadsRouter } from "@/routes/leads.routes";
import { meetingsRouter } from "@/routes/meetings.routes";
import { memoryRouter } from "@/routes/memory.routes";
import { outreachRouter } from "@/routes/outreach.routes";
import { qualificationRouter } from "@/routes/qualification.routes";
import { responsesRouter } from "@/routes/responses.routes";
import { webhooksRouter } from "@/routes/webhooks.routes";
import { whatsappRouter } from "@/routes/whatsapp.routes";

export function createServer() {
  const app = express();

  // Railway terminates TLS at its edge; without this, req.protocol and rate
  // limiting see the internal hop instead of the real client.
  app.set("trust proxy", 1);

  const allowedOrigins = env.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  // The frontend calls this API from its own server (RSC + proxy route), so
  // browsers normally never hit it cross-origin. CORS stays configurable for
  // the cases that do: local tooling, or a future direct-from-browser path.
  app.use(
    cors({
      origin: allowedOrigins.length > 0 ? allowedOrigins : false,
      credentials: false,
    }),
  );

  // 30MB: the PDF ceiling is 25MB and multipart framing adds overhead. The
  // Inngest handler is mounted before this so it can verify raw signatures.
  app.use("/api/inngest", serveInngest({ client: inngest, functions }));
  app.use(
    express.json({
      limit: "30mb",
      // Meta signs the RAW bytes of the webhook body; JSON re-serialized from
      // the parsed object won't match. Stash the buffer so
      // lib/meta-signature.ts can verify against exactly what arrived.
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: "30mb" }));

  // --- Unauthenticated: healthchecks, third-party callers, schedulers ------
  app.get("/", (_req, res) => {
    res.json({ ok: true, service: "nexaflow-backend" });
  });
  app.use("/health", healthRouter);
  app.use("/api/health", healthRouter);
  app.use("/api/cron", cronRouter);

  // --- Service-token protected -------------------------------------------
  app.use("/api/knowledge", requireServiceToken, knowledgeRouter);
  app.use("/api/icps", requireServiceToken, icpRouter);
  app.use("/api/leads", requireServiceToken, leadsRouter);
  app.use("/api/qualification", requireServiceToken, qualificationRouter);
  app.use("/api/outreach", requireServiceToken, outreachRouter);
  app.use("/api/whatsapp", requireServiceToken, whatsappRouter);
  app.use("/api/responses", requireServiceToken, responsesRouter);
  app.use("/api/meetings", requireServiceToken, meetingsRouter);
  app.use("/api/follow-up", requireServiceToken, followUpRouter);
  app.use("/api/memory", requireServiceToken, memoryRouter);

  // Webhooks authenticate per-provider (or not at all) — a third party can't
  // hold the internal token, so they're deliberately outside the guard.
  app.use("/api/webhooks", webhooksRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "not found" });
  });
  app.use(errorHandler);

  return app;
}

function start() {
  if (!env.INTERNAL_API_TOKEN) {
    console.warn(
      "[server] INTERNAL_API_TOKEN is not set — the API is UNAUTHENTICATED. " +
        "Set it in Railway and in the frontend's env before exposing this service.",
    );
  }

  const app = createServer();
  app.listen(env.PORT, () => {
    console.info(`[server] nexaflow-backend listening on :${env.PORT}`);
  });
}

start();
