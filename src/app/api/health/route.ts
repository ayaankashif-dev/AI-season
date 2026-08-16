import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/services/db";
import { has } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Deploy smoke test: confirms the app can reach Postgres from the serverless
 * runtime (pooled connection strings behave differently there than locally)
 * and reports which integrations have keys configured.
 */
export async function GET() {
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

  return NextResponse.json(
    {
      ok: database.ok,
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
        supabaseAuth: has.supabaseAuth(),
      },
    },
    { status: database.ok ? 200 : 503 },
  );
}
