import { GoogleGenAI } from "@google/genai";
import { env, has } from "@/lib/env";
import type { EmbeddingProvider } from "./types";

/**
 * Embedding generation with a provider chain, ordered by preference:
 *
 *   1. Gemini      — gemini-embedding-001, truncated via outputDimensionality
 *                    to match the configured Pinecone index (GEMINI_API_KEY).
 *   2. Voyage AI   — Anthropic's recommended embedding partner (VOYAGE_API_KEY).
 *   3. Pinecone    — hosted inference, needs no key beyond PINECONE_API_KEY.
 *   4. none        — retrieval falls back to lexical BM25 (see retrieve.ts).
 *
 * Anthropic does not ship an embeddings endpoint, which is why Claude is not in
 * this chain. Returning `null` rather than throwing is deliberate: a missing
 * embedding key must downgrade retrieval quality, never fail ingestion.
 */

export type EmbedResult = {
  provider: EmbeddingProvider;
  vectors: number[][] | null;
  dimension: number | null;
};

/** Pinecone's hosted models cap batches; stay well under to avoid 4xx. */
const BATCH_SIZE = 90;

export function activeEmbeddingProvider(): EmbeddingProvider {
  if (has.gemini()) return "gemini";
  if (process.env.VOYAGE_API_KEY) return "voyage";
  if (has.pinecone()) return "pinecone";
  return "none";
}

function batch<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

let cachedGenAI: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI {
  if (!cachedGenAI) cachedGenAI = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return cachedGenAI;
}

/** Gemini embeddings via the @google/genai SDK — one batch call per group. */
async function embedWithGemini(
  texts: string[],
  inputType: "document" | "query",
): Promise<number[][]> {
  const vectors: number[][] = [];
  const taskType = inputType === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT";
  const client = getGenAI();

  for (const group of batch(texts, BATCH_SIZE)) {
    const response = await client.models.embedContent({
      model: env.GEMINI_EMBED_MODEL,
      contents: group.map((text) => ({ role: "user", parts: [{ text }] })),
      config: { taskType, outputDimensionality: env.GEMINI_EMBED_DIMENSION },
    });

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== group.length) {
      throw new Error(
        `Gemini embedding count mismatch: got ${embeddings.length}, expected ${group.length}`,
      );
    }

    for (const embedding of embeddings) {
      if (!embedding.values) throw new Error("Gemini returned an embedding with no values");
      vectors.push(embedding.values);
    }
  }

  return vectors;
}

async function embedWithVoyage(
  texts: string[],
  inputType: "document" | "query",
): Promise<number[][]> {
  const vectors: number[][] = [];

  for (const group of batch(texts, BATCH_SIZE)) {
    const response = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.VOYAGE_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.VOYAGE_MODEL || "voyage-3.5",
        input: group,
        input_type: inputType,
      }),
    });

    if (!response.ok) {
      throw new Error(
        `Voyage embeddings failed: ${response.status} ${await response.text()}`,
      );
    }

    const payload = (await response.json()) as {
      data: { embedding: number[]; index: number }[];
    };

    // Voyage does not guarantee response order matches request order.
    const ordered = [...payload.data].sort((a, b) => a.index - b.index);
    vectors.push(...ordered.map((item) => item.embedding));
  }

  return vectors;
}

async function embedWithPinecone(
  texts: string[],
  inputType: "document" | "query",
): Promise<number[][]> {
  const { Pinecone } = await import("@pinecone-database/pinecone");
  const pc = new Pinecone({ apiKey: env.PINECONE_API_KEY });
  const vectors: number[][] = [];

  for (const group of batch(texts, BATCH_SIZE)) {
    const result = await pc.inference.embed({
      model: process.env.PINECONE_EMBED_MODEL || "multilingual-e5-large",
      inputs: group,
      parameters: {
        inputType: inputType === "query" ? "query" : "passage",
        truncate: "END",
      },
    });

    for (const item of result.data) {
      const values = (item as { values?: number[] }).values;
      if (!values) throw new Error("Pinecone returned a non-dense embedding");
      vectors.push(values);
    }
  }

  return vectors;
}

/**
 * Embeds texts with the highest-priority configured provider.
 * `inputType` matters: asymmetric models embed queries and documents
 * differently, and mixing them measurably degrades recall.
 */
export async function embedTexts(
  texts: string[],
  inputType: "document" | "query" = "document",
): Promise<EmbedResult> {
  const provider = activeEmbeddingProvider();

  if (provider === "none" || texts.length === 0) {
    return { provider: "none", vectors: null, dimension: null };
  }

  try {
    const vectors =
      provider === "gemini"
        ? await embedWithGemini(texts, inputType)
        : provider === "voyage"
          ? await embedWithVoyage(texts, inputType)
          : await embedWithPinecone(texts, inputType);

    if (vectors.length !== texts.length) {
      throw new Error(
        `Embedding count mismatch: got ${vectors.length}, expected ${texts.length}`,
      );
    }

    return { provider, vectors, dimension: vectors[0]?.length ?? null };
  } catch (error) {
    // Degrade to lexical retrieval rather than failing the whole ingestion.
    console.warn(
      `[rag:embed] provider "${provider}" failed, falling back to lexical retrieval`,
      error,
    );
    return { provider: "none", vectors: null, dimension: null };
  }
}

export async function embedQuery(query: string): Promise<number[] | null> {
  const { vectors } = await embedTexts([query], "query");
  return vectors?.[0] ?? null;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  return denominator === 0 ? 0 : dot / denominator;
}
