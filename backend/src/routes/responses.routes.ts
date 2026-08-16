import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { getResponsesForLead, ingestInboundResponse } from "@/modules/responses";

export const responsesRouter = Router();

responsesRouter.get(
  "/lead/:leadId",
  asyncRoute(async (req, res) => {
    res.json(await getResponsesForLead(req.params.leadId));
  }),
);

/** Backs both the "Simulate Reply" dev tool and the inbound email webhook. */
responsesRouter.post(
  "/",
  asyncRoute(async (req, res) => {
    res.json(await ingestInboundResponse(req.body));
  }),
);
