import { GoogleGenAI } from "@google/genai";
import { env, has } from "@/lib/env";

/**
 * Text generation via Gemini (@google/genai). Migrated from Claude —
 * ANTHROPIC_API_KEY/ANTHROPIC_MODEL_HEAVY/ANTHROPIC_MODEL_LIGHT and the
 * @anthropic-ai/sdk dependency have been removed entirely, not just
 * deprioritized. The module path/file name ("claude/client.ts") predates
 * this migration and is left as-is deliberately — renaming would touch
 * every node file's import for no behavioral gain.
 *
 * Anthropic-specific behavior that had no direct Gemini equivalent and was
 * dropped rather than translated (flagged per the migration request):
 *   - `thinking: { type: "adaptive" }` + `output_config.effort` (Claude's
 *     tunable extended-thinking effort levels). Gemini's models manage their
 *     own "thinking" budget internally with no low/medium/high effort knob
 *     exposed via this SDK version — the `effort` param below is still
 *     accepted for source compatibility with existing call sites but is
 *     currently unused by the Gemini path.
 *   - `stop_reason === "refusal"` (Claude's explicit refusal signal). Gemini
 *     surfaces this instead via `finishReason` (SAFETY / PROHIBITED_CONTENT /
 *     BLOCKLIST / RECITATION), mapped to a thrown error below.
 *   - Prompt caching and tool_use blocks were not in use anywhere in this
 *     codebase, so there was nothing to migrate for those.
 */

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!has.gemini()) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
  if (!cachedClient) cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  return cachedClient;
}

const MODELS = {
  heavy: env.GEMINI_MODEL_HEAVY,
  light: env.GEMINI_MODEL_LIGHT,
} as const;

export type ClaudeTier = keyof typeof MODELS;

export type CompleteOptions = {
  tier: ClaudeTier;
  system: string;
  prompt: string;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
};

const BLOCKED_FINISH_REASONS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION"]);

/**
 * One text completion. Gemini's flash-tier models spend a variable number of
 * internal "thinking" tokens before producing visible text, counted against
 * the same maxOutputTokens budget (empirically 400-700 tokens for a
 * qualification-style prompt) — callers' maxTokens values were originally
 * tuned for Claude (no hidden budget), so a floor here keeps structured JSON
 * output from getting truncated mid-object on the smaller per-call budgets
 * (some nodes request as little as 640).
 */
const MIN_OUTPUT_TOKENS = 2048;

export async function complete(opts: CompleteOptions): Promise<string> {
  const client = getClient();
  const model = MODELS[opts.tier];

  const response = await client.models.generateContent({
    model,
    contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
    config: {
      systemInstruction: { parts: [{ text: opts.system }] },
      maxOutputTokens: Math.max(opts.maxTokens ?? 4096, MIN_OUTPUT_TOKENS),
    },
  });

  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
    throw new Error(`Gemini declined the request (${finishReason})`);
  }

  const text = response.text?.trim();
  if (!text) {
    throw new Error(`Gemini returned an empty response (finishReason: ${finishReason ?? "unknown"})`);
  }

  return text;
}
