import { NextResponse } from "next/server";
import { backendUrl } from "@/lib/api-client";
import { env } from "@/lib/env";

/**
 * Shared body for the two Vercel Cron routes.
 *
 * Vercel sends `Authorization: Bearer $CRON_SECRET`; we verify it here and
 * then present the same header to the backend, which checks it again with its
 * own copy of CRON_SECRET. The two must match. When CRON_SECRET is unset
 * (local dev) both sides stay open, so nothing blocks on config.
 */
export async function forwardCron(request: Request, job: string) {
  const secret = env.CRON_SECRET;
  const authorization = request.headers.get("authorization");

  if (secret && authorization !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const response = await fetch(backendUrl(`api/cron/${job}`), {
      method: "POST",
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
      cache: "no-store",
    });

    const body = await response.json().catch(() => null);
    return NextResponse.json(body ?? { ok: response.ok }, {
      status: response.status,
    });
  } catch (error) {
    console.error(`[cron:${job}] Failed to reach the backend:`, error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}
