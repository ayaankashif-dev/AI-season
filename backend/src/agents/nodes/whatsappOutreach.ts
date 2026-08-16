import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import { retrieve, formatForPrompt } from "@/services/rag/retrieve";
import { checkGroundedness, type Claim } from "@/lib/guardrails";
import { extractPersonas, FALLBACK_PERSONAS } from "./decisionMaker";
import { dedupeChunks, findPersonaForRole } from "./outreach";
import type { Contact, Lead, ResearchEvidence } from "@/services/db/schema";

export type WhatsAppDraft = {
  body: string;
  citedIds: string[];
  flaggedForReview: boolean;
  invalidClaims: Claim[];
};

const PERSONA_RETRIEVAL_QUERY =
  "buyer persona decision maker role primary pain what resonates";

/**
 * WhatsApp is a fundamentally different register from email — a cold message
 * that reads like an email lands as spam. Hence the hard length ceiling, the
 * required opt-out line, and the "one question" rule: the goal of the first
 * WhatsApp touch is a reply, not a pitch.
 */
const MAX_BODY_CHARS = 600;

const SYSTEM_PROMPT = `You are a B2B salesperson writing a first-touch WhatsApp message (NOT an email).

Rules:
- WhatsApp register: short, direct, conversational, first-person. No subject line, no "Dear", no formal email sign-off, no markdown, no bullet lists.
- HARD LIMIT: under 500 characters total. Aim for 3 short lines. A long message reads as spam and gets blocked.
- Open by naming who you are and why you're messaging this specific company — one concrete, evidence-backed reason. Then ask ONE question. Do not pitch multiple things.
- Every factual or evidence-based claim (something specific about the prospect's business, a metric, a pain point, a capability of the selling company) must appear in the "claims" array with the exact citationId of the evidence or knowledge-base chunk it came from. Only cite ids given to you below — never invent one.
- Do not state anything about the prospect that isn't backed by the evidence provided. Do not promise capabilities beyond the matched service.
- Do not include a booking link or an opt-out line — both are appended separately.
- Write to the named contact's role using the persona pain/resonance language you're given.
- Return ONLY valid JSON: { "body": "...", "claims": [{ "text": "...", "citationId": "..." }] }
- No markdown wrapping, no text outside the JSON.`;

/**
 * WhatsApp outreach node — the prospect-facing counterpart to draftOutreach().
 * Same grounding contract (cite-or-drop, one regeneration attempt, then flag
 * for manual review), same persona resolution, different output shape and
 * register.
 *
 * Kept separate from draftOutreach rather than parameterized by channel: the
 * prompts, the length budget and the fallback copy differ enough that a shared
 * function would be mostly branches.
 */
export async function draftWhatsAppOutreach(opts: {
  companyId: string;
  lead: Lead;
  matchedService: { serviceName: string; rationale: string };
  contact: Contact;
  evidence: ResearchEvidence[];
}): Promise<WhatsAppDraft> {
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
          body: clamp(attempt1.body),
          citedIds: attempt1.claims.map((c) => c.citationId),
          flaggedForReview: false,
          invalidClaims: [],
        };
      }

      const retryPrompt = `${basePrompt}

## Correction required
Your previous draft cited one or more ids that are not in the allowed list, or made a claim with no citation:
${result1.invalidClaims.map((c) => `- "${c.text}" (cited: ${c.citationId || "none"})`).join("\n")}

Only cite ids from the Evidence/Knowledge base sections above. If you cannot support a claim with a real citation, remove that claim from the message entirely.`;

      const attempt2 = await runDraftPrompt(retryPrompt);
      if (attempt2) {
        const result2 = checkGroundedness(attempt2.claims, allowedIds);
        return {
          body: clamp(attempt2.body),
          citedIds: attempt2.claims
            .filter((c) => allowedIds.has(c.citationId))
            .map((c) => c.citationId),
          flaggedForReview: !result2.ok,
          invalidClaims: result2.invalidClaims,
        };
      }
    }

    console.warn(
      "[whatsappOutreach] Model failed to produce a valid draft twice, using heuristic",
    );
    return heuristicDraft(lead, matchedService, contact, evidence, persona);
  } catch (error) {
    console.error("[whatsappOutreach] Gemini call failed, using heuristic:", error);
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

## Contact being messaged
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
  body: string;
  claims: Claim[];
} | null> {
  const raw = await complete({
    tier: "heavy",
    system: SYSTEM_PROMPT,
    prompt,
    maxTokens: 512,
    effort: "medium",
  });

  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      body?: string;
      claims?: Array<{ text?: string; citationId?: string }>;
    };
    if (!parsed.body) return null;

    return {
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

/**
 * The prompt asks for under 500 characters; models overshoot. Truncating at a
 * sentence boundary keeps an over-long draft readable instead of cutting it
 * mid-word — the alternative (rejecting and regenerating) burns a round trip
 * on a purely cosmetic problem.
 */
function clamp(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= MAX_BODY_CHARS) return trimmed;

  const head = trimmed.slice(0, MAX_BODY_CHARS);
  const lastStop = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "));
  return lastStop > MAX_BODY_CHARS / 2 ? head.slice(0, lastStop + 1) : `${head.trimEnd()}…`;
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
): WhatsAppDraft {
  const topEvidence = evidence.slice(0, 1);
  const claims: Claim[] = topEvidence.map((e) => ({
    text: e.summary.slice(0, 120),
    citationId: e.id,
  }));

  const greeting = contact.fullName ? `Hi ${contact.fullName.split(" ")[0]}` : "Hi there";
  const hook = topEvidence[0]
    ? ` — saw that ${topEvidence[0].summary.slice(0, 120)}`
    : "";
  const painLine = persona
    ? ` Usually that means ${persona.pain.toLowerCase()} is a live problem.`
    : "";

  const body = clamp(
    `${greeting}, this is NexaFlow${hook}.${painLine} We build ${matchedService.serviceName} for teams like ${lead.prospectName}. Worth a quick look?`,
  );

  return {
    body,
    citedIds: claims.map((c) => c.citationId),
    flaggedForReview: false,
    invalidClaims: [],
  };
}
