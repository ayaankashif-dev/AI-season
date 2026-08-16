import { NextResponse, type NextRequest } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { backendUrl, serviceAuthHeaders } from "@/lib/api-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Session-gated proxy to the Railway backend.
 *
 * Client components can't hold INTERNAL_API_TOKEN — it would ship in the
 * browser bundle — so every browser-initiated call lands here instead. This
 * route checks the same admin session the dashboard layout enforces, then
 * forwards the request with the service token attached.
 *
 * The admin check is what keeps this from being an open relay to the whole
 * backend API: without it, anyone who could load the Vercel URL could reach
 * every endpoint the token unlocks.
 */

/** Paths the browser must never reach through this proxy. */
const BLOCKED = [/^cron(\/|$)/i, /^webhooks(\/|$)/i, /^inngest(\/|$)/i];

async function proxy(request: NextRequest, path: string[]) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const suffix = path.join("/");
  if (BLOCKED.some((pattern) => pattern.test(suffix))) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const search = request.nextUrl.search;
  const target = `${backendUrl(`api/${suffix}`)}${search}`;

  const headers: Record<string, string> = { ...serviceAuthHeaders() };
  // Forward the content type so multipart boundaries and JSON both survive;
  // everything else (cookies, host, encoding) is deliberately dropped.
  const contentType = request.headers.get("content-type");
  if (contentType) headers["content-type"] = contentType;

  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    cache: "no-store",
  });

  const payload = await response.arrayBuffer();
  return new NextResponse(payload, {
    status: response.status,
    headers: {
      "content-type":
        response.headers.get("content-type") ?? "application/json",
    },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: { path: string[] } },
) {
  return proxy(request, params.path);
}

export async function POST(
  request: NextRequest,
  { params }: { params: { path: string[] } },
) {
  return proxy(request, params.path);
}
