import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { getActiveCompany } from "@/modules/knowledge";
import {
  getDiscoveryJobStatus,
  getLeadsForPipeline,
  startLeadDiscovery,
} from "@/modules/leads";
import { getLeadDetail } from "@/modules/qualification";

export const leadsRouter = Router();

/**
 * The board's polling endpoint. Resolves the active company server-side so
 * the frontend's 4-second refresh is a single round-trip.
 */
leadsRouter.get(
  "/pipeline-cards",
  asyncRoute(async (_req, res) => {
    const company = await getActiveCompany();
    if (!company) {
      res.json([]);
      return;
    }

    const leads = await getLeadsForPipeline(company.id);
    res.json(
      leads.map((lead) => ({
        id: lead.id,
        prospectName: lead.prospectName,
        stage: lead.stage,
        qualificationScore: lead.qualificationScore,
        industry: lead.industry,
        cheapFilterReason: lead.cheapFilterReason,
        qualificationRationale: lead.qualificationRationale,
        notQualifiedReason: lead.notQualifiedReason,
        blurb: lead.blurb,
        website: lead.website,
      })),
    );
  }),
);

leadsRouter.post(
  "/discovery",
  asyncRoute(async (req, res) => {
    res.json(await startLeadDiscovery(req.body));
  }),
);

leadsRouter.get(
  "/discovery/:jobId",
  asyncRoute(async (req, res) => {
    const status = await getDiscoveryJobStatus(req.params.jobId);
    if (!status) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    res.json(status);
  }),
);

leadsRouter.get(
  "/",
  asyncRoute(async (req, res) => {
    const companyId = req.query.companyId;
    if (typeof companyId !== "string" || !companyId) {
      res.status(400).json({ error: "companyId query param is required" });
      return;
    }
    res.json(await getLeadsForPipeline(companyId));
  }),
);

/** Full detail for the lead page: lead + evidence + contacts + matched ICP. */
leadsRouter.get(
  "/:leadId",
  asyncRoute(async (req, res) => {
    const detail = await getLeadDetail(req.params.leadId);
    if (!detail) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    res.json(detail);
  }),
);
