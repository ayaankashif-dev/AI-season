import { NextResponse } from "next/server";
import { extractLeadIdFromAddress } from "@/lib/reply-routing";
import { ingestInboundResponse } from "@/actions/responses.actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Inbound reply webhook (Resend). Real thread-to-lead matching isn't
 * implemented (out of scope per the phase plan's fallback: "Simulate Reply"
 * is the primary, judged demo path) — this route is a best-effort real path
 * layered on top, not a replacement. It routes a reply to a lead via the
 * plus-addressing reply-to set on every outbound send (sales+<leadId>@...),
 * and always returns 200 regardless of outcome: a non-2xx makes providers
 * retry and can get the endpoint disabled.
 */
export async function POST(request: Request) {
  try {
    const payload = await request.json().catch(() => null);
    if (!payload) {
      return NextResponse.json({ ok: true, handled: false, reason: "unparseable body" });
    }

    const recipients: string[] = collectRecipientAddresses(payload);
    const leadId = recipients.map(extractLeadIdFromAddress).find((id): id is string => Boolean(id));
    const text = extractText(payload);

    if (!leadId || !text) {
      console.info("[webhook:email-inbound] received but couldn't route", {
        hasLeadId: Boolean(leadId),
        hasText: Boolean(text),
        at: new Date().toISOString(),
      });
      return NextResponse.json({ ok: true, handled: false });
    }

    const result = await ingestInboundResponse({ leadId, rawText: text, channel: "email" });
    return NextResponse.json({ ok: true, handled: result.ok, result });
  } catch (error) {
    console.error("[webhook:email-inbound] failed to process", error);
    return NextResponse.json({ ok: true, handled: false });
  }
}

function collectRecipientAddresses(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: Record<string, unknown> }).data ?? payload;
  const candidates = [
    (data as Record<string, unknown>).to,
    (data as Record<string, unknown>).envelope,
  ];

  const addresses: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate === "string") addresses.push(candidate);
    else if (Array.isArray(candidate)) {
      for (const item of candidate) {
        if (typeof item === "string") addresses.push(item);
        else if (item && typeof item === "object" && "email" in item) {
          addresses.push(String((item as { email: unknown }).email));
        }
      }
    }
  }
  return addresses;
}

function extractText(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = (payload as { data?: Record<string, unknown> }).data ?? payload;
  const text = (data as Record<string, unknown>).text ?? (data as Record<string, unknown>).html;
  return typeof text === "string" && text.trim().length > 0 ? text.trim() : null;
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "email-inbound" });
}
