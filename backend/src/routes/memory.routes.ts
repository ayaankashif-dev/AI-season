import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { getTimelineForLead } from "@/modules/memory";

export const memoryRouter = Router();

memoryRouter.get(
  "/timeline/:leadId",
  asyncRoute(async (req, res) => {
    res.json(await getTimelineForLead(req.params.leadId));
  }),
);
