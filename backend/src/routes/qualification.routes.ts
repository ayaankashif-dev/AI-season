import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import { getQualificationJobStatus, startQualification } from "@/modules/qualification";

export const qualificationRouter = Router();

qualificationRouter.post(
  "/start",
  asyncRoute(async (req, res) => {
    res.json(await startQualification(req.body));
  }),
);

qualificationRouter.get(
  "/status/:jobId",
  asyncRoute(async (req, res) => {
    const status = await getQualificationJobStatus(req.params.jobId);
    if (!status) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    res.json(status);
  }),
);
