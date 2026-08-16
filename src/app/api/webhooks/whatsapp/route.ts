import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * WhatsApp webhook. GET performs the Meta Cloud API verification handshake
 * (echo hub.challenge); POST receives inbound messages. Handling lands with the
 * prospect-facing bot in the extras block.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === "subscribe" && expected && token === expected && challenge) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
  }

  return NextResponse.json({ ok: true, endpoint: "whatsapp" });
}

export async function POST(request: Request) {
  try {
    const payload = await request.text();
    console.info("[webhook:whatsapp] received", {
      bytes: payload.length,
      at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[webhook:whatsapp] failed to read body", error);
  }

  return NextResponse.json({ ok: true, handled: false });
}
