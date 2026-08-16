import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { extractLeadIdFromAddress } from "@/lib/reply-routing";
import { ingestInboundResponse } from "@/modules/responses";
import {
  findLeadIdByWhatsAppNumber,
  isOptOutMessage,
  markLeadOptedOut,
} from "@/modules/whatsapp";
import { verifyTwilioSignature } from "@/lib/twilio-signature";
import { verifyMetaSignature } from "@/lib/meta-signature";
import { verifyOpenWASignature } from "@/lib/openwa-signature";
import { activeWhatsAppProvider, parseInboundWhatsApp } from "@/services/whatsapp";
import type { SignatureCheck } from "@/lib/meta-signature";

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
 * (echo hub.challenge) — kept even though inbound handling is Twilio-shaped,
 * because the verify endpoint is what Meta registration needs and costs
 * nothing to leave in place.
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

/**
 * Inbound WhatsApp messages from whichever provider is active: Meta Cloud API
 * (JSON), Twilio Sandbox (form-encoded: From, Body, MessageSid), or a
 * self-hosted OpenWA gateway (JSON).
 *
 * A sender is matched to a lead by looking their number up against
 * contacts.whatsapp_number — both sides are stored in the same normalized
 * `whatsapp:+E164` form, so this is a plain equality lookup. An unmatched
 * sender is logged and dropped: inbound messages from strangers are normal on
 * a public endpoint, not an error.
 *
 * STOP is handled before classification. Sending an opt-out through the LLM
 * classifier would burn a call and risk mislabelling the one message that must
 * never be misread.
 *
 * Always replies 200 with empty TwiML — Twilio retries non-2xx and will
 * eventually disable the endpoint, and any TwiML body would be delivered to
 * the prospect as an unreviewed auto-reply.
 */
webhooksRouter.post(
  "/whatsapp",
  asyncRoute(async (req, res) => {
    const respond = () => res.type("text/xml").send("<Response></Response>");

    try {
      // Each provider signs differently: Twilio HMAC-SHA1s the public URL plus
      // sorted form fields; Meta and OpenWA both HMAC-SHA256 the raw JSON
      // body, just under different header names and secrets.
      //
      // Dispatch is pinned to the CONFIGURED provider, deliberately not to
      // "whichever signature header is present on this request" — each
      // verify*Signature function skips verification (returns {ok:true}) when
      // ITS OWN secret env var is unset. If dispatch instead picked the
      // verifier by header name, an attacker could send
      // `X-OpenWA-Signature: anything` while only Meta is configured, get
      // routed to the (unset-secret) OpenWA verifier, and bypass Meta's real
      // signature check entirely on a state-mutating public endpoint.
      const provider = activeWhatsAppProvider();
      let signature: SignatureCheck;
      switch (provider) {
        case "twilio":
          signature = verifyTwilioSignature(req);
          break;
        case "openwa":
          signature = verifyOpenWASignature(req);
          break;
        case "meta":
        case "none":
          signature = verifyMetaSignature(req);
          break;
      }
      if (!signature.ok) {
        console.warn(`[webhook:whatsapp] rejected (${provider}) — `, signature.reason);
        res.status(403).type("text/xml").send("<Response></Response>");
        return;
      }

      // Meta also delivers status-only callbacks (sent/delivered/read) to this
      // same endpoint; those carry no message and parse to null, which is an
      // ordinary event here rather than a malformed request.
      const inbound = parseInboundWhatsApp(req.body);

      if (!inbound) {
        console.info("[webhook:whatsapp] no actionable message in payload", {
          provider,
          at: new Date().toISOString(),
        });
        respond();
        return;
      }

      const { from, text: rawText } = inbound;

      const leadId = await findLeadIdByWhatsAppNumber(from);
      if (!leadId) {
        console.info("[webhook:whatsapp] inbound from an unknown number — ignoring", {
          at: new Date().toISOString(),
        });
        respond();
        return;
      }

      if (isOptOutMessage(rawText)) {
        await markLeadOptedOut(leadId);
        console.info("[webhook:whatsapp] opt-out honored", { leadId });
        respond();
        return;
      }

      // Same path email replies take — classification, stage mapping and the
      // engagement timeline are channel-agnostic by design.
      const result = await ingestInboundResponse({
        leadId,
        rawText,
        channel: "whatsapp",
      });
      if (!result.ok) {
        console.error("[webhook:whatsapp] classification failed", result.error);
      }
    } catch (error) {
      console.error("[webhook:whatsapp] failed to process", error);
    }

    respond();
  }),
);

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
