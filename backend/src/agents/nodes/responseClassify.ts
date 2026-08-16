import { complete } from "@/services/claude/client";
import { has } from "@/lib/env";
import type { ResponseCategory } from "@/services/db/schema";

export type ClassificationResult = {
  category: ResponseCategory;
  nextAction: string;
};

const CATEGORIES: ResponseCategory[] = [
  "positive_interested",
  "meeting_requested",
  "question",
  "pricing_objection",
  "technical_objection",
  "not_interested",
  "not_now",
  "wrong_person_referral",
  "other",
];

const SYSTEM_PROMPT = `You are triaging an inbound reply to a B2B sales outreach email. Classify it into EXACTLY ONE of these categories:

- positive_interested: generally positive, wants to learn more, no specific meeting ask yet
- meeting_requested: explicitly asks for or agrees to a call/meeting/demo
- question: asks a clarifying question without objecting or committing
- pricing_objection: pushes back specifically on cost/budget/ROI
- technical_objection: pushes back on integration, security, technical fit, or feasibility
- not_interested: declines, says no, asks to be removed/unsubscribed
- not_now: interested in principle but bad timing ("check back in Q3", "too busy right now")
- wrong_person_referral: says they're not the right contact, refers to someone else
- other: doesn't fit any category above (auto-reply, out-of-office, spam, unrelated)

Return ONLY valid JSON: { "category": "<one of the exact category keys above>", "nextAction": "<one sentence recommending what the sales rep should do next>" }
No markdown, no text outside the JSON.`;

/**
 * Response classification node: light/cheap Gemini call, no RAG or citations
 * needed — this triages the reply itself rather than generating any claim
 * about the company or prospect.
 */
export async function classifyResponse(opts: {
  rawText: string;
  prospectName?: string;
  matchedService?: string | null;
}): Promise<ClassificationResult> {
  const { rawText, prospectName, matchedService } = opts;

  if (!has.llm()) {
    return heuristicClassify(rawText);
  }

  try {
    const prompt = `${prospectName ? `Prospect company: ${prospectName}\n` : ""}${matchedService ? `We pitched them: ${matchedService}\n` : ""}
Reply text:
"""
${rawText}
"""`;

    const raw = await complete({
      tier: "light",
      system: SYSTEM_PROMPT,
      prompt,
      maxTokens: 256,
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn("[responseClassify] Could not parse response, using heuristic:", raw);
      return heuristicClassify(rawText);
    }

    const parsed = JSON.parse(jsonMatch[0]) as { category?: string; nextAction?: string };
    const category = CATEGORIES.find((c) => c === parsed.category);
    if (!category) {
      console.warn("[responseClassify] Invalid category returned, using heuristic:", parsed.category);
      return heuristicClassify(rawText);
    }

    return {
      category,
      nextAction: String(parsed.nextAction || "Review and respond manually."),
    };
  } catch (error) {
    console.error("[responseClassify] Gemini call failed, using heuristic:", error);
    return heuristicClassify(rawText);
  }
}

// ---------------------------------------------------------------------------
// Heuristic fallback
// ---------------------------------------------------------------------------

function heuristicClassify(rawText: string): ClassificationResult {
  const text = rawText.toLowerCase();

  if (/\b(unsubscribe|remove me|not interested|no thanks|stop contacting)\b/.test(text)) {
    return { category: "not_interested", nextAction: "Mark as not interested, no further outreach." };
  }
  if (/\b(wrong person|not the right|please contact|reach out to|forward(ed)? this to)\b/.test(text)) {
    return { category: "wrong_person_referral", nextAction: "Follow up with the referred contact." };
  }
  if (/\b(call|meeting|demo|schedule|book a|calendar|available to chat)\b/.test(text)) {
    return { category: "meeting_requested", nextAction: "Confirm a time and send a calendar invite." };
  }
  if (/\b(price|pricing|cost|expensive|budget|afford)\b/.test(text)) {
    return { category: "pricing_objection", nextAction: "Address pricing concern with ROI/payback framing." };
  }
  if (/\b(integrat|api|security|compliance|how does it work|architecture|data privacy)\b/.test(text)) {
    return { category: "technical_objection", nextAction: "Loop in a technical resource to answer directly." };
  }
  if (/\b(not now|later|next quarter|check back|too busy|revisit)\b/.test(text)) {
    return { category: "not_now", nextAction: "Set a reminder to re-engage later." };
  }
  if (/\b(interested|sounds great|let's do it|yes please|love to|excited)\b/.test(text)) {
    return { category: "positive_interested", nextAction: "Move to propose next steps." };
  }
  if (text.includes("?")) {
    return { category: "question", nextAction: "Answer the question directly." };
  }

  return { category: "other", nextAction: "Manually review — didn't match a known pattern." };
}
