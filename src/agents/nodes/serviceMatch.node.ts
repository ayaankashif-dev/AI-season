import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import { retrieve, formatForPrompt } from "@/services/rag/retrieve";
import type { Lead } from "@/services/db/schema";
import type { Evidence } from "./deepResearch.node";
import type { RetrievedChunk } from "@/services/rag/types";

export type ServiceMatchResult = {
  serviceName: string;
  rationale: string;
  citedChunkIds: string[];
};

/**
 * Last-resort catalog when the knowledge base hasn't been ingested yet (or
 * retrieval turns up no service-portfolio chunks). Mirrors the dossier's
 * eight offers so the pipeline can still complete in demo mode without ever
 * inventing a service that doesn't exist.
 */
const FALLBACK_CATALOG = [
  "WhatsApp Business Assistant",
  "Customer Support Copilot",
  "Lead Qualification Agent",
  "Inventory Reconciliation Bot",
  "Document Intelligence Pipeline",
  "Sales Analytics Dashboard",
  "Voice IVR Replacement",
  "Internal Knowledge Assistant",
];

const RETRIEVAL_QUERY =
  "service portfolio offers catalog pricing setup fee monthly retainer";

const SYSTEM_PROMPT = `You are a B2B solutions consultant matching a qualified prospect to exactly ONE service from the selling company's own catalog.

Rules:
- You may ONLY choose a service name that appears verbatim in the "Available services" list you are given. Never invent, combine, or rename a service.
- Base your choice on the prospect's evidence (pain points, operational signals) — not just company size or industry.
- Your rationale must reference specific evidence and, where relevant, the knowledge-base context provided.
- Return ONLY valid JSON: { "service": "<exact name from the list>", "rationale": "<2-3 sentences>", "citedChunkIds": ["<chunk id>", ...] }
- citedChunkIds must be drawn only from the [id] markers shown in the knowledge base context.
- No markdown, no text outside the JSON.`;

/**
 * Service-matching node: retrieves the company's own service catalog from
 * RAG, extracts the real list of offer names present in that catalog (the
 * guardrail source of truth), then asks Gemini to pick exactly one. If the
 * model returns something outside that list, we re-prompt once with the
 * explicit list before falling back to a deterministic keyword match —
 * the pipeline must never persist an invented service.
 */
export async function matchService(opts: {
  companyId: string;
  lead: Lead;
  evidence: Evidence[];
}): Promise<ServiceMatchResult> {
  const { companyId, lead, evidence } = opts;

  const chunks = await retrieve(companyId, RETRIEVAL_QUERY, { topK: 6 });
  const catalog = extractCatalog(chunks);
  const catalogNames = catalog.length > 0 ? catalog : FALLBACK_CATALOG;
  const validIds = new Set(chunks.map((c) => c.id));

  if (!has.llm()) {
    return heuristicMatch(lead, evidence, catalogNames, chunks);
  }

  const context =
    chunks.length > 0 ? formatForPrompt(chunks) : "(no knowledge base results)";
  const evidenceSummary = evidence
    .map((e, i) => `[Evidence ${i + 1}] (${e.sourceType}): ${e.summary}`)
    .join("\n\n");

  const basePrompt = `## Available services (choose exactly one, verbatim)
${catalogNames.map((n) => `- ${n}`).join("\n")}

## Knowledge base context
${context}

## Prospect
Name: ${lead.prospectName}
Industry: ${lead.industry ?? "Unknown"}

## Research evidence
${evidenceSummary || "(no evidence gathered)"}`;

  try {
    const attempt1 = await runMatchPrompt(basePrompt);
    const validated1 = validateMatch(attempt1, catalogNames, validIds);
    if (validated1) return validated1;

    // Re-prompt once, explicit about the failure.
    const retryPrompt = `${basePrompt}

## Correction required
Your previous answer ("${attempt1?.serviceName ?? "unparseable"}") is not one of the services listed above. Choose exactly one verbatim name from the "Available services" list.`;
    const attempt2 = await runMatchPrompt(retryPrompt);
    const validated2 = validateMatch(attempt2, catalogNames, validIds);
    if (validated2) return validated2;

    console.warn(
      "[serviceMatch] Model failed to return a valid catalog service twice, using heuristic",
    );
    return heuristicMatch(lead, evidence, catalogNames, chunks);
  } catch (error) {
    console.error("[serviceMatch] Gemini call failed, using heuristic:", error);
    return heuristicMatch(lead, evidence, catalogNames, chunks);
  }
}

async function runMatchPrompt(prompt: string): Promise<{
  serviceName: string;
  rationale: string;
  citedChunkIds: string[];
} | null> {
  const raw = await complete({
    tier: "heavy",
    system: SYSTEM_PROMPT,
    prompt,
    maxTokens: 768,
    effort: "medium",
  });

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      service?: string;
      rationale?: string;
      citedChunkIds?: string[];
    };
    if (!parsed.service) return null;
    return {
      serviceName: parsed.service,
      rationale: String(parsed.rationale || ""),
      citedChunkIds: Array.isArray(parsed.citedChunkIds)
        ? parsed.citedChunkIds.map(String)
        : [],
    };
  } catch {
    return null;
  }
}

function validateMatch(
  attempt: { serviceName: string; rationale: string; citedChunkIds: string[] } | null,
  catalogNames: string[],
  validIds: Set<string>,
): ServiceMatchResult | null {
  if (!attempt) return null;

  const matched = catalogNames.find(
    (name) => name.trim().toLowerCase() === attempt.serviceName.trim().toLowerCase(),
  );
  if (!matched) return null;

  const citedChunkIds = attempt.citedChunkIds.filter((id) => validIds.has(id));

  return {
    serviceName: matched,
    rationale: attempt.rationale || `Matched to ${matched} based on prospect evidence.`,
    citedChunkIds:
      citedChunkIds.length > 0 ? citedChunkIds : Array.from(validIds).slice(0, 2),
  };
}

// ---------------------------------------------------------------------------
// Catalog extraction from RAG chunks
// ---------------------------------------------------------------------------

/**
 * Parses service names out of the ingested catalog table. The dossier's
 * table rows look like:
 *   "WhatsApp Business Assistant | $1,200 | $400 | 3 weeks"
 * This is deliberately tolerant of whitespace/formatting drift from chunking
 * rather than requiring an exact table shape.
 */
function extractCatalog(chunks: RetrievedChunk[]): string[] {
  const names = new Set<string>();
  const rowPattern = /^([A-Za-z][A-Za-z0-9/&,'.\- ]{2,60}?)\s*\|\s*\$[\d,]+\s*\|\s*\$[\d,]+\s*\|/;

  for (const chunk of chunks) {
    for (const line of chunk.text.split("\n")) {
      const match = rowPattern.exec(line.trim());
      if (match) names.add(match[1].trim());
    }
  }

  return Array.from(names);
}

// ---------------------------------------------------------------------------
// Heuristic fallback
// ---------------------------------------------------------------------------

function heuristicMatch(
  lead: Lead,
  evidence: Evidence[],
  catalogNames: string[],
  chunks: RetrievedChunk[],
): ServiceMatchResult {
  const text = [
    lead.blurb ?? "",
    lead.industry ?? "",
    ...evidence.map((e) => e.summary),
  ]
    .join(" ")
    .toLowerCase();

  let best = catalogNames[0];
  let bestScore = -1;

  for (const name of catalogNames) {
    const words = name
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3 && !["service", "assistant", "agent"].includes(w));
    const score = words.reduce(
      (sum, w) => sum + (text.includes(w) ? 1 : 0),
      0,
    );
    if (score > bestScore) {
      bestScore = score;
      best = name;
    }
  }

  const citedChunkIds = chunks.slice(0, 2).map((c) => c.id);

  return {
    serviceName: best,
    rationale:
      bestScore > 0
        ? `Heuristic match (no API key configured): keyword overlap between "${best}" and the prospect's evidence.`
        : `Heuristic default (no API key configured, no strong signal): "${best}" selected as the closest available offer.`,
    citedChunkIds,
  };
}
