"use server";

import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/services/db";
import { companies } from "@/services/db/schema";
import { ingestPdfBuffer, ingestRawText, type IngestResult } from "@/services/rag/ingest";
import { retrieve, retrieveWithConflicts } from "@/services/rag/retrieve";
import type { RetrievedChunk } from "@/services/rag/types";

/**
 * Thin action layer: validate, delegate to services/, return a serializable
 * result. Actions never throw across the boundary — a rejected Server Action
 * surfaces as an unhelpful digest in production, so failures come back as
 * `{ ok: false, error }` for the UI to render.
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

export async function ingestCompanyPdf(
  formData: FormData,
): Promise<ActionResult<{ result: IngestResult }>> {
  try {
    const file = formData.get("file");
    const companyName = String(formData.get("companyName") ?? "").trim();
    const companyId = formData.get("companyId");

    if (!companyName) {
      return { ok: false, error: "Company name is required" };
    }
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Select a PDF to upload" };
    }
    if (file.size > MAX_PDF_BYTES) {
      return {
        ok: false,
        error: `PDF is ${(file.size / 1024 / 1024).toFixed(1)}MB; the limit is 25MB`,
      };
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return { ok: false, error: "Only .pdf files are supported here — use the paste tab otherwise" };
    }

    const result = await ingestPdfBuffer({
      companyName,
      data: new Uint8Array(await file.arrayBuffer()),
      companyId: typeof companyId === "string" && companyId ? companyId : undefined,
    });

    revalidatePath("/onboarding");
    return { ok: true, result };
  } catch (error) {
    console.error("[action:ingestCompanyPdf]", error);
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
    revalidatePath("/onboarding");
    return { ok: true, result };
  } catch (error) {
    console.error("[action:ingestCompanyText]", error);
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
    console.error("[action:queryKnowledgeBase]", error);
    return { ok: false, error: toError(error) };
  }
}

/** Re-exported for agent nodes in later phases. */
export { retrieve };
