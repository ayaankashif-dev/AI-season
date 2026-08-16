import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { extractLeadIdFromAddress } from "@/lib/reply-routing";
import { ingestInboundResponse } from "@/modules/responses";

export const webhooksRouter = Router();

/**
 * Inbound reply webhook (Resend). Real thread-to-lead matching isn't
 * implemented (out of scope per the phase plan's fallback: "Simulate Reply"
 * is the primary, judged demo path) — this route is a best-effort real path
 * layered on top, not a replacement. It routes a reply to a lead via the
 * plus-addressing reply-to set on every outbound send (sales+<leadId>@...),
 * and always returns 200 regardless of outcome: a non-2xx makes providers
 * retry and can get the endpoint disabled.
 *
 * Webhooks are mounted outside the service-token guard — the caller is a
 * third party that can't hold the internal token.
 */
webhooksRouter.post(
  "/email-inbound",
  asyncRoute(async (req, res) => {
    try {
      const payload = req.body;
      if (!payload || typeof payload !== "object") {
        res.json({ ok: true, handled: false, reason: "unparseable body" });
        return;
      }

      const recipients = collectRecipientAddresses(payload);
      const leadId = recipients
        .map(extractLeadIdFromAddress)
        .find((id): id is string => Boolean(id));
      const text = extractText(payload);

      if (!leadId || !text) {
        console.info("[webhook:email-inbound] received but couldn't route", {
          hasLeadId: Boolean(leadId),
          hasText: Boolean(text),
          at: new Date().toISOString(),
        });
        res.json({ ok: true, handled: false });
        return;
      }

      const result = await ingestInboundResponse({
        leadId,
        rawText: text,
        channel: "email",
      });
      res.json({ ok: true, handled: result.ok, result });
    } catch (error) {
      console.error("[webhook:email-inbound] failed to process", error);
      res.json({ ok: true, handled: false });
    }
  }),
);

webhooksRouter.get("/email-inbound", (_req, res) => {
  res.json({ ok: true, endpoint: "email-inbound" });
});

/**
 * WhatsApp webhook. GET performs the Meta Cloud API verification handshake
 * (echo hub.challenge); POST receives inbound messages. Handling lands with
 * the prospect-facing bot in the extras block.
 */
webhooksRouter.get("/whatsapp", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;

  if (
    mode === "subscribe" &&
    expected &&
    token === expected &&
    typeof challenge === "string"
  ) {
    res.type("text/plain").send(challenge);
    return;
  }

  res.json({ ok: true, endpoint: "whatsapp" });
});

webhooksRouter.post("/whatsapp", (req, res) => {
  try {
    const payload = JSON.stringify(req.body ?? {});
    console.info("[webhook:whatsapp] received", {
      bytes: payload.length,
      at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[webhook:whatsapp] failed to read body", error);
  }

  res.json({ ok: true, handled: false });
});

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
  const text =
    (data as Record<string, unknown>).text ?? (data as Record<string, unknown>).html;
  return typeof text === "string" && text.trim().length > 0 ? text.trim() : null;
}
