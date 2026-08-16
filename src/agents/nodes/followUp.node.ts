import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import { retrieve, formatForPrompt } from "@/services/rag/retrieve";
import { checkGroundedness, type Claim } from "@/lib/guardrails";
import { extractPersonas, FALLBACK_PERSONAS } from "./decisionMaker.node";
import type { Contact, Lead, ResearchEvidence } from "@/services/db/schema";
import type { OutreachDraft } from "./outreach.node";

const PERSONA_RETRIEVAL_QUERY =
  "buyer persona decision maker role primary pain what resonates";

const SYSTEM_PROMPT = `You are a B2B sales copywriter drafting a brief follow-up email (email #2 in a sequence) to a prospect who has not replied to the first outreach email.

Rules:
- This must read as a genuine follow-up, not a repeat of the first email — reference that you reached out before, briefly, without being pushy or apologetic.
- Keep it SHORT: 3-5 sentences, well under 100 words. A follow-up should take seconds to read.
- Write to the contact's role, matching what their persona guidance says resonates with them.
- Every factual or evidence-based claim must appear in the "claims" array with the exact citationId of the evidence or knowledge-base chunk it came from. Only cite ids given to you below — never invent one.
- Do not repeat the first email's exact wording. Either surface one new angle from the evidence, or simply restate the core value proposition in fewer, different words.
- Do not include a meeting link or booking CTA — that is appended separately.
- Sign off as "The NexaFlow Team".
- Return ONLY valid JSON: { "subject": "...", "body": "...", "claims": [{ "text": "...", "citationId": "..." }] }
- No markdown wrapping, no text outside the JSON.`;

/**
 * Follow-up node: drafts a distinct second-touch email for a contacted lead
 * that hasn't replied. Mirrors outreach.node.ts's citation/guardrail
 * discipline — a follow-up is still a generation step and must not invent
 * claims either.
 */
export async function draftFollowUp(opts: {
  companyId: string;
  lead: Lead;
  matchedService: { serviceName: string; rationale: string };
  contact: Contact;
  evidence: ResearchEvidence[];
  previousEmail: { subject: string; body: string };
}): Promise<OutreachDraft> {
  const { companyId, lead, matchedService, contact, evidence, previousEmail } = opts;

  const personaChunks = await retrieve(companyId, PERSONA_RETRIEVAL_QUERY, { topK: 6 });
  const personas = extractPersonas(personaChunks);
  const persona =
    findPersonaForRole(contact.role, personas) ??
    findPersonaForRole(contact.role, FALLBACK_PERSONAS);

  const allowedIds = new Set<string>([
    ...evidence.map((e) => e.id),
    ...personaChunks.map((c) => c.id),
  ]);

  if (!has.llm()) {
    return heuristicFollowUp(lead, matchedService, evidence);
  }

  const basePrompt = `## Prospect
Company: ${lead.prospectName}
Industry: ${lead.industry ?? "Unknown"}

## Matched service
${matchedService.serviceName} — ${matchedService.rationale}

## Contact
Role: ${contact.role ?? "Unknown role"}
${persona ? `What resonates with them: ${persona.resonates}` : ""}

## Previous email (already sent, do not repeat verbatim)
Subject: ${previousEmail.subject}
Body: ${previousEmail.body}

## Research evidence (citationId in brackets)
${evidence.map((e) => `[${e.id}] (${e.sourceType ?? "other"}): ${e.summary}`).join("\n\n") || "(no evidence gathered)"}

## Knowledge base context (citationId in brackets)
${personaChunks.length > 0 ? formatForPrompt(personaChunks) : "(no knowledge base results)"}`;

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
          citedIds: attempt2.claims.filter((c) => allowedIds.has(c.citationId)).map((c) => c.citationId),
          flaggedForReview: !result2.ok,
          invalidClaims: result2.invalidClaims,
        };
      }
    }

    console.warn("[followUp] Model failed to produce a valid draft twice, using heuristic");
    return heuristicFollowUp(lead, matchedService, evidence);
  } catch (error) {
    console.error("[followUp] Gemini call failed, using heuristic:", error);
    return heuristicFollowUp(lead, matchedService, evidence);
  }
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
    maxTokens: 640,
    effort: "low",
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

function findPersonaForRole(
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

function heuristicFollowUp(
  lead: Lead,
  matchedService: { serviceName: string; rationale: string },
  evidence: ResearchEvidence[],
): OutreachDraft {
  const topEvidence = evidence.slice(0, 1);
  const claims: Claim[] = topEvidence.map((e) => ({
    text: e.summary.slice(0, 160),
    citationId: e.id,
  }));

  const body = `Hi again,

Wanted to circle back in case my last note got buried. We work with companies like ${lead.prospectName} on ${matchedService.serviceName.toLowerCase()} — ${matchedService.rationale.slice(0, 140)}

Worth a quick chat?

The NexaFlow Team`;

  return {
    subject: `Re: ${matchedService.serviceName} for ${lead.prospectName}`,
    body,
    citedIds: claims.map((c) => c.citationId),
    flaggedForReview: false,
    invalidClaims: [],
  };
}
