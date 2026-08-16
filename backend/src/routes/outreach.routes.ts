import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import {
  approveAndSendOutreach,
  draftOutreachForLead,
  getOutreachEmailsForLead,
} from "@/modules/outreach";

export const outreachRouter = Router();

outreachRouter.get(
  "/lead/:leadId",
  asyncRoute(async (req, res) => {
    res.json(await getOutreachEmailsForLead(req.params.leadId));
  }),
);

outreachRouter.post(
  "/draft",
  asyncRoute(async (req, res) => {
    res.json(await draftOutreachForLead(req.body));
  }),
);

outreachRouter.post(
  "/send",
  asyncRoute(async (req, res) => {
    res.json(await approveAndSendOutreach(req.body));
  }),
);
