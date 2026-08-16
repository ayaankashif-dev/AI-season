import { env, has } from "@/lib/env";
import type { Chunk, VectorBackend } from "./types";

/**
 * Vector storage, abstracted so retrieval works with or without Pinecone.
 *
 * Pinecone is the real backend. When PINECONE_API_KEY is absent — or the index
 * is unreachable — chunks and their vectors are kept in Postgres and searched
 * in process. That keeps the demo runnable with zero third-party services,
 * which is the whole point of the seeded-fallback rule.
 */

export type StoredVector = {
  id: string;
  values: number[] | null;
  chunk: Chunk;
};

export function activeVectorBackend(): VectorBackend {
  return has.pinecone() ? "pinecone" : "local";
}

export function namespaceFor(companyId: string): string {
  return `company-${companyId}`;
}

/** Pinecone metadata values must be primitives or string arrays — no nulls. */
function toPineconeMetadata(chunk: Chunk): Record<string, string | number | boolean> {
  const metadata: Record<string, string | number | boolean> = {
    text: chunk.text,
    pageNumber: chunk.pageNumber,
    chunkIndex: chunk.chunkIndex,
    hasConflict: chunk.hasConflict,
    containsTable: chunk.containsTable,
    charCount: chunk.charCount,
  };

  if (chunk.sectionTitle) metadata.sectionTitle = chunk.sectionTitle;
  if (chunk.recordDate) metadata.recordDate = chunk.recordDate;
  if (chunk.recordDateIso) metadata.recordDateIso = chunk.recordDateIso;

  return metadata;
}

export function chunkFromPineconeMetadata(
  id: string,
  metadata: Record<string, unknown>,
): Chunk {
  return {
    id,
    text: String(metadata.text ?? ""),
    sectionTitle: (metadata.sectionTitle as string) ?? null,
    pageNumber: Number(metadata.pageNumber ?? 0),
    chunkIndex: Number(metadata.chunkIndex ?? 0),
    hasConflict: Boolean(metadata.hasConflict),
    recordDate: (metadata.recordDate as string) ?? null,
    recordDateIso: (metadata.recordDateIso as string) ?? null,
    containsTable: Boolean(metadata.containsTable),
    charCount: Number(metadata.charCount ?? 0),
  };
}

async function getIndex() {
  const { Pinecone } = await import("@pinecone-database/pinecone");
  const pc = new Pinecone({ apiKey: env.PINECONE_API_KEY });
  return pc.index(env.PINECONE_INDEX_NAME);
}

/**
 * Creates the index if it does not exist. Serverless spec keeps setup to a
 * single call so a fresh Pinecone account works without console clicks.
 */
export async function ensureIndex(dimension: number): Promise<void> {
  const { Pinecone } = await import("@pinecone-database/pinecone");
  const pc = new Pinecone({ apiKey: env.PINECONE_API_KEY });

  const existing = await pc.listIndexes();
  if (existing.indexes?.some((index) => index.name === env.PINECONE_INDEX_NAME)) {
    return;
  }

  await pc.createIndex({
    name: env.PINECONE_INDEX_NAME,
    dimension,
    metric: "cosine",
    spec: { serverless: { cloud: "aws", region: "us-east-1" } },
    waitUntilReady: true,
  });
}

/**
 * Upserts vectors into the company's namespace. Returns the backend actually
 * used, which may be "local" if Pinecone was configured but failed.
 */
export async function upsertVectors(
  companyId: string,
  records: StoredVector[],
): Promise<VectorBackend> {
  const withVectors = records.filter(
    (record): record is StoredVector & { values: number[] } =>
      Array.isArray(record.values) && record.values.length > 0,
  );

  // No embeddings at all means lexical retrieval — nothing to send to Pinecone.
  if (!has.pinecone() || withVectors.length === 0) return "local";

  try {
    await ensureIndex(withVectors[0].values.length);
    const index = (await getIndex()).namespace(namespaceFor(companyId));

    // Pinecone caps upsert payload size; batch conservatively.
    const BATCH = 80;
    for (let i = 0; i < withVectors.length; i += BATCH) {
      await index.upsert({
        records: withVectors.slice(i, i + BATCH).map((record) => ({
          id: record.id,
          values: record.values,
          metadata: toPineconeMetadata(record.chunk),
        })),
      });
    }

    return "pinecone";
  } catch (error) {
    console.warn(
      "[rag:store] Pinecone upsert failed, falling back to local vectors",
      error,
    );
    return "local";
  }
}

export async function queryPinecone(
  companyId: string,
  vector: number[],
  topK: number,
): Promise<{ id: string; score: number; chunk: Chunk }[]> {
  const index = (await getIndex()).namespace(namespaceFor(companyId));
  const result = await index.query({
    vector,
    topK,
    includeMetadata: true,
  });

  return (result.matches ?? []).map((match) => ({
    id: match.id,
    score: match.score ?? 0,
    chunk: chunkFromPineconeMetadata(match.id, match.metadata ?? {}),
  }));
}

/** Removes a company's namespace so re-ingesting does not leave stale chunks. */
export async function clearNamespace(companyId: string): Promise<void> {
  if (!has.pinecone()) return;

  try {
    const index = (await getIndex()).namespace(namespaceFor(companyId));
    await index.deleteAll();
  } catch (error) {
    // A namespace that never existed is not an error worth surfacing.
    console.warn("[rag:store] clearNamespace skipped", error);
  }
}
