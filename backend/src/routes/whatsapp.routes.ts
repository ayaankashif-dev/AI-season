import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { env } from "@/lib/env";
import {
  approveAndSendWhatsApp,
  draftWhatsAppForLead,
  getWhatsAppMessagesForLead,
  setContactWhatsAppNumber,
} from "@/modules/whatsapp";
import { activeWhatsAppProvider } from "@/services/whatsapp";

export const whatsappRouter = Router();

/**
 * Proxies the OpenWA gateway's own session status. Unlike Meta/Twilio, an
 * OpenWA send can start failing at any time for a reason invisible to this
 * backend — the phone went offline, the device got unlinked, WhatsApp
 * restricted the account — and today the only symptom would be sends
 * returning 409. This surfaces that directly instead of waiting for a failed
 * send to notice.
 *
 * Deliberately NOT folded into GET /health: that route is Railway's
 * healthcheck path and must stay independent of a second service being up.
 */
whatsappRouter.get(
  "/gateway-status",
  asyncRoute(async (_req, res) => {
    if (activeWhatsAppProvider() !== "openwa") {
      res.json({ ok: true, provider: activeWhatsAppProvider(), applicable: false });
      return;
    }

    try {
      const url = `${env.OPENWA_BASE_URL.replace(/\/+$/, "")}/api/sessions/${encodeURIComponent(env.OPENWA_SESSION_ID)}`;
      const response = await fetch(url, {
        headers: { "X-API-Key": env.OPENWA_API_KEY },
        signal: AbortSignal.timeout(env.OPENWA_TIMEOUT_MS),
      });
      const body = await response.json().catch(() => ({}));

      res.status(response.ok ? 200 : 502).json({
        ok: response.ok,
        provider: "openwa",
        applicable: true,
        session: body,
      });
    } catch (error) {
      res.status(502).json({
        ok: false,
        provider: "openwa",
        applicable: true,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }),
);

whatsappRouter.get(
  "/lead/:leadId",
  asyncRoute(async (req, res) => {
    res.json(await getWhatsAppMessagesForLead(req.params.leadId));
  }),
);

whatsappRouter.post(
  "/draft",
  asyncRoute(async (req, res) => {
    res.json(await draftWhatsAppForLead(req.body));
  }),
);

whatsappRouter.post(
  "/send",
  asyncRoute(async (req, res) => {
    res.json(await approveAndSendWhatsApp(req.body));
  }),
);

whatsappRouter.post(
  "/contact-number",
  asyncRoute(async (req, res) => {
    res.json(await setContactWhatsAppNumber(req.body));
  }),
);
