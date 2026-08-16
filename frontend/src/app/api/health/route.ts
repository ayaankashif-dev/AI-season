import { NextResponse } from "next/server";
import { backendUrl, serviceAuthHeaders } from "@/lib/api-client";
import { env, has } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Deploy smoke test for the Vercel side: confirms this deployment can reach
 * the Railway backend with its service token, and echoes the backend's own
 * database/integration report so one request tells you whether the split
 * deployment is wired up end to end.
 */
export async function GET() {
  let backend: { ok: boolean; status?: number; error?: string; body?: unknown };

  try {
    const response = await fetch(backendUrl("health"), {
      headers: serviceAuthHeaders(),
      cache: "no-store",
    });
    backend = {
      ok: response.ok,
      status: response.status,
      body: await response.json().catch(() => null),
    };
  } catch (error) {
    backend = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  return NextResponse.json(
    {
      ok: backend.ok,
      service: "nexaflow-frontend",
      backendUrl: env.BACKEND_URL,
      serviceTokenConfigured: Boolean(env.INTERNAL_API_TOKEN),
      supabaseAuth: has.supabaseAuth(),
      backend,
    },
    { status: backend.ok ? 200 : 503 },
  );
}
