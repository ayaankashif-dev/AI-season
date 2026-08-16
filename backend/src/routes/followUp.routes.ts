import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { forceFollowUpNow, getFollowUpEligibleLeads } from "@/modules/followUp";

export const followUpRouter = Router();

followUpRouter.get(
  "/eligible",
  asyncRoute(async (_req, res) => {
    res.json(await getFollowUpEligibleLeads());
  }),
);

/** Dev trigger: bypasses the 3-day age gate for one lead, nothing else. */
followUpRouter.post(
  "/force",
  asyncRoute(async (req, res) => {
    res.json(await forceFollowUpNow(req.body));
  }),
);
