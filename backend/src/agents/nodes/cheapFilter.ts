import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import type { Icp } from "@/services/db/schema";

export type CheapFilterResult = {
  pass: boolean;
  reason: string;
};

const SYSTEM_PROMPT = `You are a B2B lead-qualification pre-filter. You will receive an Ideal Customer Profile (ICP) and a short blurb about a candidate company.

Your job: decide quickly whether this candidate is a plausible fit worth spending time researching.

Rules:
- Be reasonably inclusive — when in doubt, pass the candidate through.
- Your reason must be a single sentence explaining why it passed or failed.
- Return ONLY valid JSON: { "pass": true/false, "reason": "..." }
- No markdown, no explanation outside the JSON.`;

/**
 * Cheap, fast Gemini call (light tier / flash-lite) — no tool calls.
 * This MUST run before any expensive deep research step.
 *
 * When no Gemini key is configured, uses a heuristic fallback
 * that always passes (the demo should still work without API keys).
 */
export async function cheapFilter(
  icp: Icp,
  candidate: { name: string; blurb: string },
): Promise<CheapFilterResult> {
  if (!has.llm()) {
    return heuristicFallback(icp, candidate);
  }

  try {
    const icpDescription = [
      icp.industry && `Industry: ${icp.industry}`,
      icp.location && `Location: ${icp.location}`,
      icp.companySizeMin && `Min employees: ${icp.companySizeMin}`,
      icp.companySizeMax && `Max employees: ${icp.companySizeMax}`,
      icp.specialTarget && `Special focus: ${icp.specialTarget}`,
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = `ICP:
${icpDescription || "General B2B companies"}

Candidate company: ${candidate.name}
Blurb: ${candidate.blurb}`;

    const raw = await complete({
      tier: "light",
      system: SYSTEM_PROMPT,
      prompt,
      maxTokens: 256,
    });

    // Extract JSON from the response (handle possible markdown wrapping)
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn("[cheapFilter] Could not parse response, passing by default:", raw);
      return { pass: true, reason: "Filter response was unparseable; passed by default." };
    }

    const parsed = JSON.parse(jsonMatch[0]) as { pass: boolean; reason: string };
    return {
      pass: Boolean(parsed.pass),
      reason: String(parsed.reason || "No reason given."),
    };
  } catch (error) {
    console.error("[cheapFilter] Error, falling back to heuristic:", error);
    return heuristicFallback(icp, candidate);
  }
}

/**
 * Deterministic heuristic fallback when Gemini is unavailable.
 * Checks for simple keyword overlap between ICP and blurb.
 */
function heuristicFallback(
  icp: Icp,
  candidate: { name: string; blurb: string },
): CheapFilterResult {
  const blurbLower = candidate.blurb.toLowerCase();
  const signals: string[] = [];

  if (icp.industry) {
    const industryLower = icp.industry.toLowerCase();
    if (blurbLower.includes(industryLower)) {
      signals.push("industry match");
    }
  }

  if (icp.location) {
    const locLower = icp.location.toLowerCase();
    if (blurbLower.includes(locLower)) {
      signals.push("location match");
    }
  }

  if (icp.specialTarget) {
    const keywords = icp.specialTarget.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    const hits = keywords.filter((k) => blurbLower.includes(k));
    if (hits.length > 0) {
      signals.push(`keyword matches: ${hits.join(", ")}`);
    }
  }

  // Always pass in fallback mode — the seeded data is designed to be plausible
  const reason =
    signals.length > 0
      ? `Heuristic pass: ${signals.join("; ")}.`
      : "Passed by default (no API key configured for AI filtering).";

  return { pass: true, reason };
}
