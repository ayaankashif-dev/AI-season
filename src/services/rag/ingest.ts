import { eq } from "drizzle-orm";
import { db } from "@/services/db";
import { companies, knowledgeChunks } from "@/services/db/schema";
import { chunkDocument } from "./chunk";
import { embedTexts } from "./embed";
import { documentFromText, extractPdf } from "./extractPdf";
import { activeVectorBackend, clearNamespace, namespaceFor, upsertVectors } from "./store";
import type { ExtractedDocument } from "./types";

/**
 * The single ingestion path. PDF and pasted text differ only in how the
 * ExtractedDocument is produced — everything after that is shared, which is why
 * both Server Actions land here.
 */

export type IngestResult = {
  companyId: string;
  chunkCount: number;
  pageCount: number;
  extractor: string;
  embeddingProvider: string;
  vectorBackend: string;
  conflictChunkCount: number;
  tableChunkCount: number;
};

export async function ingestDocument(input: {
  companyName: string;
  document: ExtractedDocument;
  sourceType: "pdf" | "text";
  /** Re-ingest into an existing company instead of creating a new one. */
  companyId?: string;
}): Promise<IngestResult> {
  const { companyName, document, sourceType } = input;

  // 1. Create (or reset) the company row up front, so a failure mid-ingest is
  //    visible as `failed` rather than leaving a silently empty knowledge base.
  let companyId = input.companyId;

  if (companyId) {
    await db
      .delete(knowledgeChunks)
      .where(eq(knowledgeChunks.companyId, companyId));
    await clearNamespace(companyId);
    await db
      .update(companies)
      .set({
        name: companyName,
        rawSourceType: sourceType,
        ingestStatus: "pending",
        ingestError: null,
        chunkCount: 0,
      })
      .where(eq(companies.id, companyId));
  } else {
    const [created] = await db
      .insert(companies)
      .values({
        name: companyName,
        rawSourceType: sourceType,
        // Namespace needs the id, which we only have post-insert; patched below.
        pineconeNamespace: "pending",
        ingestStatus: "pending",
      })
      .returning({ id: companies.id });

    companyId = created.id;
    await db
      .update(companies)
      .set({ pineconeNamespace: namespaceFor(companyId) })
      .where(eq(companies.id, companyId));
  }

  try {
    // 2. Chunk with section/page/conflict metadata.
    const chunks = chunkDocument(document, companyId);
    if (chunks.length === 0) {
      throw new Error(
        "No text could be extracted. If this is a scanned PDF, paste the text instead.",
      );
    }

    // 3. Embed. Returns provider "none" when no key is configured, in which
    //    case retrieval uses BM25 and ingestion still succeeds.
    const { provider, vectors } = await embedTexts(
      chunks.map((chunk) => chunk.text),
      "document",
    );

    // 4. Upsert to Pinecone when available; otherwise vectors live in Postgres.
    const backend = await upsertVectors(
      companyId,
      chunks.map((chunk, index) => ({
        id: chunk.id,
        values: vectors?.[index] ?? null,
        chunk,
      })),
    );

    // 5. Persist chunks. Local vectors are only stored when Pinecone is not the
    //    backend, so we do not duplicate megabytes of floats for no reason.
    const keepLocalVectors = backend === "local";

    await db.insert(knowledgeChunks).values(
      chunks.map((chunk) => ({
        companyId: companyId!,
        chunkText: chunk.text,
        sectionTitle: chunk.sectionTitle,
        pageNumber: chunk.pageNumber,
        pineconeVectorId: chunk.id,
        chunkIndex: chunk.chunkIndex,
        hasConflict: chunk.hasConflict,
        recordDate: chunk.recordDate,
        recordDateIso: chunk.recordDateIso,
        charCount: chunk.charCount,
        embedding: keepLocalVectors ? (vectors?.[chunk.chunkIndex] ?? null) : null,
      })),
    );

    await db
      .update(companies)
      .set({
        ingestStatus: "ready",
        chunkCount: chunks.length,
        vectorBackend: backend,
        embeddingProvider: provider,
        ingestError: null,
      })
      .where(eq(companies.id, companyId));

    return {
      companyId,
      chunkCount: chunks.length,
      pageCount: document.totalPages,
      extractor: document.extractor,
      embeddingProvider: provider,
      vectorBackend: backend,
      conflictChunkCount: chunks.filter((chunk) => chunk.hasConflict).length,
      tableChunkCount: chunks.filter((chunk) => chunk.containsTable).length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(companies)
      .set({ ingestStatus: "failed", ingestError: message })
      .where(eq(companies.id, companyId));
    throw error;
  }
}

export async function ingestPdfBuffer(input: {
  companyName: string;
  data: Uint8Array;
  companyId?: string;
}): Promise<IngestResult> {
  const document = await extractPdf(input.data);
  return ingestDocument({
    companyName: input.companyName,
    document,
    sourceType: "pdf",
    companyId: input.companyId,
  });
}

export async function ingestRawText(input: {
  companyName: string;
  text: string;
  companyId?: string;
}): Promise<IngestResult> {
  const document = documentFromText(input.text);
  return ingestDocument({
    companyName: input.companyName,
    document,
    sourceType: "text",
    companyId: input.companyId,
  });
}
