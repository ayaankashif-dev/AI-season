import { Router } from "express";
import { sql } from "drizzle-orm";
import { asyncRoute } from "@/http/middleware";
import { db } from "@/services/db";
import { env, has } from "@/lib/env";
import { activeWhatsAppProvider } from "@/services/whatsapp";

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
        metaWhatsApp: has.metaWhatsApp(),
        openwa: has.openwa(),
        // Which provider sends: "meta", "twilio", "openwa", or "none" (logged no-op).
        whatsappProvider: activeWhatsAppProvider(),
        // Can't verify from the server that the recipient is reachable — only
        // that a number is configured. Meta additionally requires the number
        // to be a registered test recipient AND the 24h window to be open;
        // Twilio requires the sandbox join; OpenWA requires its session to be
        // `ready` (see GET /api/whatsapp/gateway-status). Send a real test
        // alert to confirm.
        adminWhatsAppNumberConfigured: Boolean(process.env.ADMIN_WHATSAPP_NUMBER),
        // False means the public inbound WhatsApp webhook accepts unsigned
        // POSTs — see lib/meta-signature.ts, lib/twilio-signature.ts, and
        // lib/openwa-signature.ts.
        whatsappInboundSignatureVerified: whatsappSignatureVerified(),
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

function whatsappSignatureVerified(): boolean {
  switch (activeWhatsAppProvider()) {
    case "twilio":
      return Boolean(process.env.TWILIO_AUTH_TOKEN);
    case "openwa":
      return Boolean(process.env.OPENWA_WEBHOOK_SECRET);
    case "meta":
    case "none":
      return Boolean(process.env.META_APP_SECRET);
  }
}
