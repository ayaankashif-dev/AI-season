import { Router } from "express";
import { sql } from "drizzle-orm";
import { asyncRoute } from "@/http/middleware";
import { db } from "@/services/db";
import { env, has } from "@/lib/env";

export const healthRouter = Router();

/**
 * Deploy smoke test: confirms the service can reach Postgres from Railway
 * (pooled connection strings behave differently there than locally) and
 * reports which integrations have keys configured. Unauthenticated on
 * purpose — Railway's healthcheck hits it before any token is in play.
 */
healthRouter.get(
  "/",
  asyncRoute(async (_req, res) => {
    let database: { ok: boolean; error?: string };
    try {
      await db.execute(sql`select 1`);
      database = { ok: true };
    } catch (error) {
      database = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    res.status(database.ok ? 200 : 503).json({
      ok: database.ok,
      service: "nexaflow-backend",
      database,
      integrations: {
        llm: has.llm(),
        gemini: has.gemini(),
        pinecone: has.pinecone(),
        tavily: has.tavily(),
        apollo: has.apollo(),
        hunter: has.hunter(),
        resend: has.resend(),
        twilio: has.twilio(),
        // Can't verify the sandbox "join" step from the server — only that the
        // number is configured. Send a real test alert to confirm delivery.
        adminWhatsAppNumberConfigured: Boolean(process.env.ADMIN_WHATSAPP_NUMBER),
        calcom: has.calcom(),
      },
      auth: {
        // Surfaces the misconfiguration the startup warning also flags, so a
        // deployed-but-open API is visible without reading Railway logs.
        serviceTokenRequired: Boolean(env.INTERNAL_API_TOKEN),
      },
    });
  }),
);
