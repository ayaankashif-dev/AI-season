import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import { retrieve, formatForPrompt } from "@/services/rag/retrieve";
import type { Icp, Lead } from "@/services/db/schema";
import type { Evidence } from "./deepResearch.node";

export type QualificationResult = {
  score: number;
  rationale: string;
};

const SYSTEM_PROMPT = `You are a senior B2B sales strategist and lead qualification expert. You will receive:
1. An Ideal Customer Profile (ICP) from the selling company
2. Knowledge base excerpts about the selling company's own ideal-customer signals and negative-ICP flags
3. Research evidence gathered about a prospect company

Your job: produce a qualification score (0-100) and a detailed rationale explaining your reasoning.

## Scoring guidelines

- 80-100: Strong fit — clear pain signals matching ICP, right size/industry/location, evidence of budget and decision-making authority, active buying signals
- 60-79: Moderate fit — partial ICP overlap, some positive signals but gaps (e.g., right industry but unclear budget, or right size but different geography)
- 40-59: Weak fit — marginal alignment, significant gaps or red flags but not a definitive no
- 0-39: Poor fit — clear mismatch, negative signals present, or disqualifying factors

## Negative signals to watch for (do NOT just restate company size/location):
- No clear operational owner for the problem the seller solves
- Evidence of "fully autonomous AI" expectations that are unrealistic
- Company is too early-stage with no budget for enterprise tooling
- Evidence they already use a competing solution and are locked in
- Industry or regulatory constraints that make the seller's solution impractical
- Company is downsizing, in financial distress, or has frozen spending

## Few-shot examples

### Example 1 — High score (88)
ICP: { industry: "FinTech", location: "US", companySizeMin: 50, companySizeMax: 500 }
Evidence: "PayStream has 200 employees, recently raised Series B ($40M), their VP of Sales posted about 'struggling to scale outbound beyond 5 SDRs', they currently use a basic CRM without AI features, and their tech blog mentions evaluating sales automation tools."
Output: { "score": 88, "rationale": "Strong ICP fit: FinTech with 200 employees, US-based. Active buying signals — VP Sales publicly described scaling pain, recent Series B provides budget headroom, and they're evaluating sales automation tools. No competing lock-in detected. The only gap is that their exact outbound challenges aren't fully detailed in the evidence." }

### Example 2 — Low score (28)
ICP: { industry: "SaaS", location: "Europe", companySizeMin: 100, companySizeMax: 1000 }
Evidence: "TinyBot is a 12-person AI startup in Lagos. The founder tweeted they want 'a fully autonomous AI that replaces all human sales reps.' Their website shows they raised $500K pre-seed. LinkedIn shows no dedicated sales or marketing hires."
Output: { "score": 28, "rationale": "Poor fit: 12 employees is well below the 100-minimum ICP threshold. Pre-seed funding ($500K) suggests no budget for enterprise sales tooling. The founder's expectation of 'fully autonomous AI replacing all human sales reps' is an unrealistic red flag — our tool augments humans, it doesn't replace them. No operational sales owner exists to champion the purchase. Geographic mismatch (Lagos vs Europe ICP)." }

### Example 3 — Medium score (62)
ICP: { industry: "HealthTech", location: "North America", companySizeMin: 50, companySizeMax: 500 }
Evidence: "MedFlow has 180 employees in Toronto. They sell compliance software to hospitals. Recent news mentions slow sales growth and hiring a new CRO. No evidence of existing sales automation tooling, but their sales cycle is 12-18 months due to hospital procurement."
Output: { "score": 62, "rationale": "Moderate fit: Right industry (HealthTech), right size (180), right geography (Toronto = North America). The new CRO hire signals awareness of sales problems. However, the 12-18 month hospital procurement cycle means our sales automation may have limited impact on their specific bottleneck — their problem is buyer-side slowness, not seller-side efficiency. Worth pursuing but expectations should be tempered." }

## Output format
Return ONLY valid JSON: { "score": <number 0-100>, "rationale": "<detailed multi-sentence explanation>" }
No markdown wrapping, no text outside the JSON.`;

/**
 * Qualification node: heavy Gemini call combining ICP + evidence + RAG context.
 * Produces a score (0-100) and rationale. Falls back to heuristic when no
 * Gemini key is configured.
 */
export async function qualifyLead(opts: {
  icp: Icp;
  lead: Lead;
  evidence: Evidence[];
  companyId: string;
}): Promise<QualificationResult> {
  const { icp, lead, evidence, companyId } = opts;

  if (!has.llm()) {
    return heuristicQualification(icp, lead, evidence);
  }

  try {
    // Retrieve RAG chunks about the selling company's own ICP/negative-ICP signals
    let ragContext = "(no knowledge base available)";
    try {
      const ragChunks = await retrieve(companyId, 
        "ideal customer profile negative signals disqualifying factors target customer criteria", 
        { topK: 4 }
      );
      if (ragChunks.length > 0) {
        ragContext = formatForPrompt(ragChunks);
      }
    } catch {
      console.warn("[qualification] RAG retrieval failed, proceeding without");
    }

    const icpDescription = [
      icp.industry && `industry: "${icp.industry}"`,
      icp.location && `location: "${icp.location}"`,
      icp.companySizeMin && `companySizeMin: ${icp.companySizeMin}`,
      icp.companySizeMax && `companySizeMax: ${icp.companySizeMax}`,
      icp.specialTarget && `specialTarget: "${icp.specialTarget}"`,
    ]
      .filter(Boolean)
      .join(", ");

    const evidenceSummaries = evidence
      .map(
        (e, i) =>
          `[Evidence ${i + 1}] (${e.sourceType}${e.sourceUrl ? `, ${e.sourceUrl}` : ""}):\n${e.summary}`,
      )
      .join("\n\n");

    const prompt = `## ICP
{ ${icpDescription || "General B2B companies"} }

## Knowledge base context (selling company's own ICP signals)
${ragContext}

## Prospect
Name: ${lead.prospectName}
Industry: ${lead.industry ?? "Unknown"}
Website: ${lead.website ?? "Unknown"}

## Research evidence
${evidenceSummaries || "(no evidence gathered)"}`;

    const raw = await complete({
      tier: "heavy",
      system: SYSTEM_PROMPT,
      prompt,
      maxTokens: 1024,
      effort: "medium",
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn("[qualification] Could not parse response:", raw);
      return heuristicQualification(icp, lead, evidence);
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      score: number;
      rationale: string;
    };

    return {
      score: Math.max(0, Math.min(100, Math.round(parsed.score))),
      rationale: String(parsed.rationale || "No rationale provided."),
    };
  } catch (error) {
    console.error("[qualification] Gemini call failed, using heuristic:", error);
    return heuristicQualification(icp, lead, evidence);
  }
}

// ---------------------------------------------------------------------------
// Heuristic fallback
// ---------------------------------------------------------------------------

function heuristicQualification(
  icp: Icp,
  lead: Lead,
  evidence: Evidence[],
): QualificationResult {
  let score = 50; // baseline
  const reasons: string[] = [];

  // Industry match
  if (icp.industry && lead.industry) {
    if (lead.industry.toLowerCase().includes(icp.industry.toLowerCase())) {
      score += 15;
      reasons.push(`Industry match (${lead.industry})`);
    } else {
      score -= 5;
      reasons.push(`Industry mismatch (${lead.industry} vs ICP: ${icp.industry})`);
    }
  }

  // Evidence quantity bonus
  if (evidence.length >= 3) {
    score += 10;
    reasons.push("Rich evidence available");
  } else if (evidence.length >= 2) {
    score += 5;
    reasons.push("Moderate evidence available");
  } else {
    reasons.push("Limited evidence");
  }

  // Pain signal detection
  const allText = evidence.map((e) => e.summary).join(" ").toLowerCase();
  const painSignals = [
    "struggle", "challenge", "bottleneck", "manual",
    "scaling", "low response", "overwhelm", "inefficient",
  ];
  const matchedPains = painSignals.filter((s) => allText.includes(s));
  if (matchedPains.length > 0) {
    score += matchedPains.length * 5;
    reasons.push(`Pain signals detected: ${matchedPains.join(", ")}`);
  }

  // Budget signals
  if (/\b(raised|series [a-e]|funding|revenue)\b/i.test(allText)) {
    score += 8;
    reasons.push("Budget/funding signals present");
  }

  // Special target keyword overlap
  if (icp.specialTarget) {
    const keywords = icp.specialTarget
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const hits = keywords.filter((k) => allText.includes(k));
    if (hits.length > 0) {
      score += hits.length * 3;
      reasons.push(`ICP focus matches: ${hits.join(", ")}`);
    }
  }

  score = Math.max(0, Math.min(100, score));

  return {
    score,
    rationale: `Heuristic qualification (no API key configured). ${reasons.join(". ")}.`,
  };
}
