import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import {
  approveAndSendWhatsApp,
  draftWhatsAppForLead,
  getWhatsAppMessagesForLead,
  setContactWhatsAppNumber,
} from "@/modules/whatsapp";

export const whatsappRouter = Router();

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
