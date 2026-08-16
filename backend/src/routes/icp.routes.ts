import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { createIcp, getIcp, getIcps } from "@/modules/icp";

export const icpRouter = Router();

icpRouter.get(
  "/",
  asyncRoute(async (req, res) => {
    const companyId = req.query.companyId;
    if (typeof companyId !== "string" || !companyId) {
      res.status(400).json({ error: "companyId query param is required" });
      return;
    }
    res.json(await getIcps(companyId));
  }),
);

icpRouter.get(
  "/:icpId",
  asyncRoute(async (req, res) => {
    const icp = await getIcp(req.params.icpId);
    if (!icp) {
      res.status(404).json({ error: "ICP not found" });
      return;
    }
    res.json(icp);
  }),
);

icpRouter.post(
  "/",
  asyncRoute(async (req, res) => {
    res.json(await createIcp(req.body));
  }),
);
