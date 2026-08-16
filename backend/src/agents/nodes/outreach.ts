import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import { retrieve, formatForPrompt } from "@/services/rag/retrieve";
import { checkGroundedness, type Claim } from "@/lib/guardrails";
import { extractPersonas, FALLBACK_PERSONAS } from "./decisionMaker";
import type { Contact, Lead, ResearchEvidence } from "@/services/db/schema";

export type OutreachDraft = {
  subject: string;
  body: string;
  citedIds: string[];
  flaggedForReview: boolean;
  invalidClaims: Claim[];
};

const PERSONA_RETRIEVAL_QUERY =
  "buyer persona decision maker role primary pain what resonates";

const SYSTEM_PROMPT = `You are a B2B sales copywriter drafting a first-touch outreach email.

Rules:
- Write ONLY to the named contact's role, in language that matches what their persona guidance says resonates with them. A technical/integration-focused persona reads differently from a support/response-time-focused persona — use the specific pain/resonance language you're given, don't default to generic copy.
- Every factual or evidence-based claim (something specific about the prospect's business, a metric, a pain point, a capability of the selling company) must appear in the "claims" array with the exact citationId of the evidence or knowledge-base chunk it came from. Only cite ids that are given to you below — never invent one.
- Do not state anything about the prospect that isn't backed by the evidence provided. Do not promise capabilities beyond the matched service.
- Keep the body under 150 words, no markdown formatting, plain email prose. Do not include a meeting link or booking CTA — that is appended separately.
- Sign off as "The NexaFlow Team".
- Return ONLY valid JSON: { "subject": "...", "body": "...", "claims": [{ "text": "...", "citationId": "..." }] }
- No markdown wrapping, no text outside the JSON.`;

/**
 * Outreach node: drafts a role-personalized email for the top-ranked
 * contact, citing only research evidence or RAG chunks actually retrieved.
 * Runs the groundedness guardrail and regenerates once on failure before
 * flagging the draft for manual review rather than silently sending
 * unverified claims.
 */
export async function draftOutreach(opts: {
  companyId: string;
  lead: Lead;
  matchedService: { serviceName: string; rationale: string };
  contact: Contact;
  evidence: ResearchEvidence[];
}): Promise<OutreachDraft> {
  const { companyId, lead, matchedService, contact, evidence } = opts;

  const [personaChunks, serviceChunks] = await Promise.all([
    retrieve(companyId, PERSONA_RETRIEVAL_QUERY, { topK: 6 }),
    retrieve(companyId, `${matchedService.serviceName} pricing features benefits`, {
      topK: 4,
    }),
  ]);

  const personas = extractPersonas(personaChunks);
  const persona =
    findPersonaForRole(contact.role, personas) ??
    findPersonaForRole(contact.role, FALLBACK_PERSONAS);

  const allChunks = dedupeChunks([...personaChunks, ...serviceChunks]);
  const allowedIds = new Set<string>([
    ...evidence.map((e) => e.id),
    ...allChunks.map((c) => c.id),
  ]);

  if (!has.llm()) {
    return heuristicDraft(lead, matchedService, contact, evidence, persona);
  }

  const basePrompt = buildPrompt({
    lead,
    matchedService,
    contact,
    evidence,
    persona,
    context: allChunks.length > 0 ? formatForPrompt(allChunks) : "(no knowledge base results)",
  });

  try {
    const attempt1 = await runDraftPrompt(basePrompt);
    if (attempt1) {
      const result1 = checkGroundedness(attempt1.claims, allowedIds);
      if (result1.ok) {
        return {
          subject: attempt1.subject,
          body: attempt1.body,
          citedIds: attempt1.claims.map((c) => c.citationId),
          flaggedForReview: false,
          invalidClaims: [],
        };
      }

      const retryPrompt = `${basePrompt}

## Correction required
Your previous draft cited one or more ids that are not in the allowed list, or made a claim with no citation:
${result1.invalidClaims.map((c) => `- "${c.text}" (cited: ${c.citationId || "none"})`).join("\n")}

Only cite ids from the Evidence/Knowledge base sections above. If you cannot support a claim with a real citation, remove that claim from the email entirely.`;

      const attempt2 = await runDraftPrompt(retryPrompt);
      if (attempt2) {
        const result2 = checkGroundedness(attempt2.claims, allowedIds);
        return {
          subject: attempt2.subject,
          body: attempt2.body,
          citedIds: attempt2.claims
            .filter((c) => allowedIds.has(c.citationId))
            .map((c) => c.citationId),
          flaggedForReview: !result2.ok,
          invalidClaims: result2.invalidClaims,
        };
      }
    }

    console.warn("[outreach] Model failed to produce a valid draft twice, using heuristic");
    return heuristicDraft(lead, matchedService, contact, evidence, persona);
  } catch (error) {
    console.error("[outreach] Gemini call failed, using heuristic:", error);
    return heuristicDraft(lead, matchedService, contact, evidence, persona);
  }
}

// ---------------------------------------------------------------------------
// Prompting
// ---------------------------------------------------------------------------

function buildPrompt(opts: {
  lead: Lead;
  matchedService: { serviceName: string; rationale: string };
  contact: Contact;
  evidence: ResearchEvidence[];
  persona: { role: string; pain: string; resonates: string } | null;
  context: string;
}): string {
  const { lead, matchedService, contact, evidence, persona, context } = opts;

  const evidenceBlock = evidence
    .map((e) => `[${e.id}] (${e.sourceType ?? "other"}): ${e.summary}`)
    .join("\n\n");

  return `## Prospect
Company: ${lead.prospectName}
Industry: ${lead.industry ?? "Unknown"}

## Matched service
${matchedService.serviceName} — ${matchedService.rationale}

## Contact being written to
Role: ${contact.role ?? "Unknown role"}
Name: ${contact.fullName ?? "(no verified name — address by role/title, not a fabricated name)"}
${
  persona
    ? `Their primary pain: ${persona.pain}\nWhat resonates with them: ${persona.resonates}`
    : "No specific persona guidance found for this role — keep the framing role-appropriate but general."
}

## Research evidence (citationId in brackets)
${evidenceBlock || "(no evidence gathered)"}

## Knowledge base context (citationId in brackets)
${context}`;
}

async function runDraftPrompt(prompt: string): Promise<{
  subject: string;
  body: string;
  claims: Claim[];
} | null> {
  const raw = await complete({
    tier: "heavy",
    system: SYSTEM_PROMPT,
    prompt,
    maxTokens: 1024,
    effort: "medium",
  });

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      subject?: string;
      body?: string;
      claims?: Array<{ text?: string; citationId?: string }>;
    };
    if (!parsed.subject || !parsed.body) return null;

    return {
      subject: parsed.subject,
      body: parsed.body,
      claims: (parsed.claims ?? []).map((c) => ({
        text: String(c.text ?? ""),
        citationId: String(c.citationId ?? ""),
      })),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Persona lookup
// ---------------------------------------------------------------------------

/** Exported for whatsappOutreach.ts, which resolves personas identically. */
export function findPersonaForRole(
  role: string | null,
  personas: { role: string; pain: string; resonates: string }[],
): { role: string; pain: string; resonates: string } | null {
  if (!role) return null;
  const roleLower = role.toLowerCase();

  const exact = personas.find((p) => p.role.toLowerCase() === roleLower);
  if (exact) return exact;

  const fuzzy = personas.find(
    (p) => roleLower.includes(p.role.toLowerCase()) || p.role.toLowerCase().includes(roleLower),
  );
  return fuzzy ?? null;
}

export function dedupeChunks<T extends { id: string }>(chunks: T[]): T[] {
  const seen = new Set<string>();
  return chunks.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

// ---------------------------------------------------------------------------
// Heuristic fallback (no Gemini key) — fully grounded by construction
// ---------------------------------------------------------------------------

function heuristicDraft(
  lead: Lead,
  matchedService: { serviceName: string; rationale: string },
  contact: Contact,
  evidence: ResearchEvidence[],
  persona: { role: string; pain: string; resonates: string } | null,
): OutreachDraft {
  const topEvidence = evidence.slice(0, 2);
  const evidenceLines = topEvidence.map((e) => `- ${e.summary.slice(0, 160)}`).join("\n");
  const claims: Claim[] = topEvidence.map((e) => ({
    text: e.summary.slice(0, 160),
    citationId: e.id,
  }));

  const painLine = persona
    ? ` I imagine ${persona.pain.toLowerCase()} is on your radar.`
    : "";

  const body = `Hi there,

I came across ${lead.prospectName} and wanted to reach out.${painLine}

A few things stood out:
${evidenceLines || "- We think there may be a fit based on your industry and stage."}

We think our ${matchedService.serviceName} could help — ${matchedService.rationale.slice(0, 200)}

Happy to share more if useful.

The NexaFlow Team`;

  return {
    subject: `${matchedService.serviceName} for ${lead.prospectName}`,
    body,
    citedIds: claims.map((c) => c.citationId),
    flaggedForReview: false,
    invalidClaims: [],
  };
}
