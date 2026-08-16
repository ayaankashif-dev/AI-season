import { eq } from "drizzle-orm";
import { db } from "@/services/db";
import { knowledgeChunks } from "@/services/db/schema";
import { has } from "@/lib/env";
import { cosineSimilarity, embedQuery } from "./embed";
import { queryPinecone } from "./store";
import type { Chunk, RetrievedChunk } from "./types";

/**
 * Retrieval with graceful degradation:
 *
 *   Pinecone vector search → local vector search (Postgres-held vectors)
 *   → BM25 lexical search.
 *
 * The lexical tier is what makes a zero-API-key demo work. It is genuinely
 * useful rather than a stub: queries in this domain ("what does X charge for a
 * WhatsApp assistant") are keyword-dense, which is where BM25 is strongest.
 */

export type RetrieveOptions = {
  topK?: number;
  /** Restrict to chunks from the conflicting-records section. */
  onlyConflicting?: boolean;
  /** Drop results scoring below this. Scales differ per tier, so keep it low. */
  minScore?: number;
};

const DEFAULT_TOP_K = 6;

// --- BM25 ------------------------------------------------------------------

const K1 = 1.5;
const B = 0.75;

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "do", "does", "for", "from",
  "has", "have", "how", "i", "in", "is", "it", "its", "of", "on", "or", "that",
  "the", "their", "them", "there", "they", "this", "to", "was", "we", "what",
  "when", "where", "which", "who", "why", "will", "with", "you", "your",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s$%.-]/gu, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** Standard Okapi BM25 over the chunk set. */
export function bm25Search(
  query: string,
  chunks: Chunk[],
  topK: number,
): RetrievedChunk[] {
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0 || chunks.length === 0) return [];

  const docs = chunks.map((chunk) => tokenize(chunk.text));
  const docLengths = docs.map((doc) => doc.length);
  const avgLength =
    docLengths.reduce((sum, length) => sum + length, 0) / docs.length || 1;

  const termFrequencies = docs.map((doc) => {
    const counts = new Map<string, number>();
    for (const token of doc) counts.set(token, (counts.get(token) ?? 0) + 1);
    return counts;
  });

  const documentFrequency = new Map<string, number>();
  for (const term of new Set(queryTerms)) {
    let count = 0;
    for (const frequencies of termFrequencies) {
      if (frequencies.has(term)) count += 1;
    }
    documentFrequency.set(term, count);
  }

  const scored = chunks.map((chunk, index) => {
    let score = 0;

    for (const term of queryTerms) {
      const frequency = termFrequencies[index].get(term);
      if (!frequency) continue;

      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      const norm = 1 - B + B * (docLengths[index] / avgLength);
      score += idf * ((frequency * (K1 + 1)) / (frequency + K1 * norm));
    }

    // Small boost for tables: pricing and ICP questions are answered by rows,
    // and a table chunk is usually the one a human would cite.
    if (chunk.containsTable) score *= 1.08;

    return { ...chunk, score, matchedBy: "lexical" as const };
  });

  return scored
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

// --- Store access ----------------------------------------------------------

function rowToChunk(row: typeof knowledgeChunks.$inferSelect): Chunk {
  return {
    id: row.pineconeVectorId,
    text: row.chunkText,
    sectionTitle: row.sectionTitle,
    pageNumber: row.pageNumber ?? 0,
    chunkIndex: row.chunkIndex,
    hasConflict: row.hasConflict,
    recordDate: row.recordDate,
    recordDateIso: row.recordDateIso,
    containsTable: /\s\|\s/.test(row.chunkText),
    charCount: row.charCount,
  };
}

async function loadChunksFromDb(
  companyId: string,
): Promise<{ chunk: Chunk; embedding: number[] | null }[]> {
  const rows = await db
    .select()
    .from(knowledgeChunks)
    .where(eq(knowledgeChunks.companyId, companyId));

  return rows.map((row) => ({
    chunk: rowToChunk(row),
    embedding: Array.isArray(row.embedding) ? (row.embedding as number[]) : null,
  }));
}

// --- Public API ------------------------------------------------------------

/**
 * Retrieves the top-k chunks for a query. Every result carries its chunk id,
 * page, section, and conflict metadata, so any downstream claim is citable —
 * that traceability is what the guardrail layer checks against.
 */
export async function retrieve(
  companyId: string,
  query: string,
  options: RetrieveOptions = {},
): Promise<RetrievedChunk[]> {
  const { topK = DEFAULT_TOP_K, onlyConflicting = false, minScore = 0 } = options;

  const filter = (results: RetrievedChunk[]) =>
    results
      .filter((result) => (onlyConflicting ? result.hasConflict : true))
      .filter((result) => result.score >= minScore)
      .slice(0, topK);

  const queryVector = await embedQuery(query);

  // Tier 1: Pinecone.
  if (queryVector && has.pinecone()) {
    try {
      // Over-fetch so post-filtering still returns a full page of results.
      const matches = await queryPinecone(companyId, queryVector, topK * 3);
      if (matches.length > 0) {
        return filter(
          matches.map((match) => ({
            ...match.chunk,
            score: match.score,
            matchedBy: "vector" as const,
          })),
        );
      }
    } catch (error) {
      console.warn("[rag:retrieve] Pinecone query failed, using local", error);
    }
  }

  const stored = await loadChunksFromDb(companyId);
  if (stored.length === 0) return [];

  // Tier 2: local vectors held in Postgres.
  if (queryVector) {
    const withVectors = stored.filter(
      (entry): entry is { chunk: Chunk; embedding: number[] } =>
        entry.embedding !== null && entry.embedding.length === queryVector.length,
    );

    if (withVectors.length > 0) {
      const scored = withVectors
        .map((entry) => ({
          ...entry.chunk,
          score: cosineSimilarity(queryVector, entry.embedding),
          matchedBy: "vector" as const,
        }))
        .sort((a, b) => b.score - a.score);

      return filter(scored);
    }
  }

  // Tier 3: lexical.
  return filter(
    bm25Search(
      query,
      stored.map((entry) => entry.chunk),
      topK * 3,
    ),
  );
}

/**
 * Retrieves both sides of a conflicting record, newest first, so an agent can
 * be shown the superseded and current statements together and told to prefer
 * the later date rather than silently picking one.
 */
export async function retrieveWithConflicts(
  companyId: string,
  query: string,
  options: RetrieveOptions = {},
): Promise<{ results: RetrievedChunk[]; conflicting: RetrievedChunk[] }> {
  const results = await retrieve(companyId, query, options);

  const conflicting = [...results]
    .filter((result) => result.hasConflict)
    .sort((a, b) => {
      // Undated records sort last; among dated ones, newest wins.
      if (!a.recordDateIso) return 1;
      if (!b.recordDateIso) return -1;
      return b.recordDateIso.localeCompare(a.recordDateIso);
    });

  return { results, conflicting };
}

/** Formats retrieved chunks for a prompt, with citation markers agents must reuse. */
export function formatForPrompt(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return "(no knowledge base results)";

  return chunks
    .map((chunk) => {
      const location = [
        chunk.sectionTitle ? `section: ${chunk.sectionTitle}` : null,
        `page ${chunk.pageNumber}`,
        chunk.hasConflict
          ? `CONFLICTING RECORD${chunk.recordDate ? ` dated ${chunk.recordDate}` : " (undated)"}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");

      return `[${chunk.id}] (${location})\n${chunk.text}`;
    })
    .join("\n\n---\n\n");
}
