import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import type { Lead, ResearchEvidence, LeadResponse } from "@/services/db/schema";

export type MeetingBriefing = {
  problem: string;
  service: string;
  objections: string;
  discussionPoints: string[];
};

const SYSTEM_PROMPT = `You are preparing a sales rep's pre-meeting briefing from a lead's history. This is internal — it will never be seen by the prospect.

Rules:
- Base everything strictly on the evidence, matched service, and responses given to you. Do not invent details.
- "problem" is 1-2 sentences on the prospect's core operational pain, drawn from the research evidence.
- "objections" summarizes any pricing/technical objections or questions raised in their replies. If there are none, say "No objections raised yet."
- "discussionPoints" is exactly 2-3 short, concrete talking points for the call (e.g. what to lead with, what to address proactively).
- Return ONLY valid JSON: { "problem": "...", "objections": "...", "discussionPoints": ["...", "..."] }
- No markdown, no text outside the JSON.`;

/**
 * Synthesizes the pre-meeting briefing sent to the admin in the 30-minute
 * WhatsApp/email reminder: the lead's core problem, matched service,
 * objections/questions raised, and 2-3 discussion points — pulled from the
 * lead's actual evidence and reply history, not generated generically.
 */
export async function generateMeetingBriefing(opts: {
  lead: Lead;
  matchedService: { serviceName: string; rationale: string } | null;
  evidence: ResearchEvidence[];
  responses: LeadResponse[];
}): Promise<MeetingBriefing> {
  const { lead, matchedService, evidence, responses } = opts;
  const service = matchedService?.serviceName ?? "No service matched yet";

  if (!has.llm()) {
    return heuristicBriefing(lead, matchedService, evidence, responses);
  }

  try {
    const evidenceBlock = evidence
      .map((e) => `- (${e.sourceType ?? "other"}) ${e.summary}`)
      .join("\n");
    const responsesBlock = responses
      .map((r) => `- [${r.category ?? "uncategorized"}] "${r.rawText}"`)
      .join("\n");

    const prompt = `## Prospect
${lead.prospectName} (${lead.industry ?? "unknown industry"})

## Matched service
${service}${matchedService ? ` — ${matchedService.rationale}` : ""}

## Research evidence
${evidenceBlock || "(none gathered)"}

## Reply history
${responsesBlock || "(no replies yet)"}`;

    const raw = await complete({
      tier: "heavy",
      system: SYSTEM_PROMPT,
      prompt,
      maxTokens: 640,
      effort: "low",
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return heuristicBriefing(lead, matchedService, evidence, responses);

    const parsed = JSON.parse(jsonMatch[0]) as {
      problem?: string;
      objections?: string;
      discussionPoints?: string[];
    };

    return {
      problem: parsed.problem || "No problem summary available.",
      service,
      objections: parsed.objections || "No objections raised yet.",
      discussionPoints:
        Array.isArray(parsed.discussionPoints) && parsed.discussionPoints.length > 0
          ? parsed.discussionPoints.slice(0, 3)
          : ["Confirm the core pain point still stands.", "Walk through pricing and timeline."],
    };
  } catch (error) {
    console.error("[meeting] Briefing generation failed, using heuristic:", error);
    return heuristicBriefing(lead, matchedService, evidence, responses);
  }
}

function heuristicBriefing(
  lead: Lead,
  matchedService: { serviceName: string; rationale: string } | null,
  evidence: ResearchEvidence[],
  responses: LeadResponse[],
): MeetingBriefing {
  const problem =
    evidence[0]?.summary.slice(0, 200) ??
    `${lead.prospectName} — no research evidence on file yet.`;

  const objectionResponses = responses.filter((r) =>
    ["pricing_objection", "technical_objection", "question"].includes(r.category ?? ""),
  );
  const objections =
    objectionResponses.length > 0
      ? objectionResponses.map((r) => `[${r.category}] ${r.rawText.slice(0, 140)}`).join(" | ")
      : "No objections raised yet.";

  return {
    problem,
    service: matchedService?.serviceName ?? "No service matched yet",
    objections,
    discussionPoints: [
      "Recap the pain point identified in research.",
      matchedService
        ? `Walk through how ${matchedService.serviceName} addresses it.`
        : "Confirm which service fits best.",
      "Address any open objections before discussing next steps.",
    ],
  };
}
