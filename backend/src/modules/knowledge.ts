import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/services/db";
import { companies } from "@/services/db/schema";
import { ingestPdfBuffer, ingestRawText, type IngestResult } from "@/services/rag/ingest";
import { retrieve, retrieveWithConflicts } from "@/services/rag/retrieve";
import type { RetrievedChunk } from "@/services/rag/types";

/**
 * Thin module layer: validate, delegate to services/, return a serializable
 * result. Modules never throw across the HTTP boundary — an unhandled
 * rejection would surface to the frontend as an opaque 500, so failures come
 * back as `{ ok: false, error }` for the route to serialize and the UI to
 * render verbatim.
 */

export type ActionResult<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

const MAX_PDF_BYTES = 25 * 1024 * 1024;

const textSchema = z.object({
  companyName: z.string().trim().min(1, "Company name is required").max(200),
  text: z
    .string()
    .trim()
    .min(200, "Paste at least a couple of paragraphs so chunking is meaningful"),
  companyId: z.string().uuid().optional(),
});

function toError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type PdfUpload = {
  companyName: string;
  filename: string;
  data: Uint8Array;
  companyId?: string;
};

/**
 * Takes an already-buffered upload rather than a FormData/File — multipart
 * parsing belongs to the route (routes/knowledge.routes.ts), so this stays
 * callable from scripts and Inngest steps with no web-request in scope.
 */
export async function ingestCompanyPdf(
  input: PdfUpload,
): Promise<ActionResult<{ result: IngestResult }>> {
  try {
    const companyName = input.companyName.trim();

    if (!companyName) {
      return { ok: false, error: "Company name is required" };
    }
    if (!input.data || input.data.byteLength === 0) {
      return { ok: false, error: "Select a PDF to upload" };
    }
    if (input.data.byteLength > MAX_PDF_BYTES) {
      return {
        ok: false,
        error: `PDF is ${(input.data.byteLength / 1024 / 1024).toFixed(1)}MB; the limit is 25MB`,
      };
    }
    if (!input.filename.toLowerCase().endsWith(".pdf")) {
      return { ok: false, error: "Only .pdf files are supported here — use the paste tab otherwise" };
    }

    const result = await ingestPdfBuffer({
      companyName,
      data: input.data,
      companyId: input.companyId || undefined,
    });

    return { ok: true, result };
  } catch (error) {
    console.error("[module:ingestCompanyPdf]", error);
    return { ok: false, error: toError(error) };
  }
}

export async function ingestCompanyText(
  input: z.input<typeof textSchema>,
): Promise<ActionResult<{ result: IngestResult }>> {
  try {
    const parsed = textSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0].message };
    }

    const result = await ingestRawText(parsed.data);
    return { ok: true, result };
  } catch (error) {
    console.error("[module:ingestCompanyText]", error);
    return { ok: false, error: toError(error) };
  }
}

/** The knowledge base the rest of the pipeline reads from. */
export async function getActiveCompany() {
  const [company] = await db
    .select()
    .from(companies)
    .orderBy(desc(companies.createdAt))
    .limit(1);

  return company ?? null;
}

export async function getCompany(companyId: string) {
  const [company] = await db
    .select()
    .from(companies)
    .where(eq(companies.id, companyId))
    .limit(1);

  return company ?? null;
}

/** Manual retrieval probe, used by the onboarding page's spot-check panel. */
export async function queryKnowledgeBase(input: {
  companyId: string;
  query: string;
  topK?: number;
}): Promise<
  ActionResult<{ results: RetrievedChunk[]; conflicting: RetrievedChunk[] }>
> {
  try {
    const query = input.query.trim();
    if (!query) return { ok: false, error: "Enter a question" };

    const { results, conflicting } = await retrieveWithConflicts(
      input.companyId,
      query,
      { topK: input.topK ?? 5 },
    );

    return { ok: true, results, conflicting };
  } catch (error) {
    console.error("[module:queryKnowledgeBase]", error);
    return { ok: false, error: toError(error) };
  }
}

/** Re-exported for agent nodes in later phases. */
export { retrieve };
