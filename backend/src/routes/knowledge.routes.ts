import { Router } from "express";
import multer from "multer";
import { asyncRoute } from "@/http/middleware";
import {
  getActiveCompany,
  getCompany,
  ingestCompanyPdf,
  ingestCompanyText,
  queryKnowledgeBase,
} from "@/modules/knowledge";

const MAX_PDF_BYTES = 25 * 1024 * 1024;

// Memory storage: ingestion streams the buffer straight into the RAG pipeline,
// so there's nothing to gain from spilling it to disk first.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES },
});

export const knowledgeRouter = Router();

knowledgeRouter.get(
  "/active-company",
  asyncRoute(async (_req, res) => {
    res.json(await getActiveCompany());
  }),
);

knowledgeRouter.get(
  "/company/:companyId",
  asyncRoute(async (req, res) => {
    res.json(await getCompany(req.params.companyId));
  }),
);

knowledgeRouter.post(
  "/ingest/pdf",
  upload.single("file"),
  asyncRoute(async (req, res) => {
    if (!req.file) {
      res.json({ ok: false, error: "Select a PDF to upload" });
      return;
    }

    res.json(
      await ingestCompanyPdf({
        companyName: String(req.body?.companyName ?? ""),
        filename: req.file.originalname,
        data: new Uint8Array(req.file.buffer),
        companyId: req.body?.companyId ? String(req.body.companyId) : undefined,
      }),
    );
  }),
);

knowledgeRouter.post(
  "/ingest/text",
  asyncRoute(async (req, res) => {
    res.json(await ingestCompanyText(req.body));
  }),
);

knowledgeRouter.post(
  "/query",
  asyncRoute(async (req, res) => {
    res.json(await queryKnowledgeBase(req.body));
  }),
);
