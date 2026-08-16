/**
 * Groundedness guardrail: every factual claim a generation node makes must be
 * traceable to a citation id from research evidence or a RAG-retrieved chunk.
 * Generation nodes are expected to emit a structured `claims` list alongside
 * the human-readable draft; this module never inspects free text directly —
 * that would be unreliable — it validates the citations the model itself
 * declared it used.
 *
 * Never invent a fact, a person's identity, or a capability the company
 * doesn't offer: this is a scored, checked requirement, not a style
 * preference (see project guardrail memory).
 */

export type Claim = {
  text: string;
  citationId: string;
};

export type GuardrailResult = {
  ok: boolean;
  invalidClaims: Claim[];
};

/**
 * Validates that every claim's citationId is one of the ids the caller
 * actually retrieved (research evidence row ids + RAG chunk ids). A claim
 * citing an id outside that set is either hallucinated or references a
 * source never shown to the model — either way it fails groundedness.
 */
export function checkGroundedness(
  claims: Claim[],
  allowedCitationIds: Set<string> | string[],
): GuardrailResult {
  const allowed =
    allowedCitationIds instanceof Set ? allowedCitationIds : new Set(allowedCitationIds);

  const invalidClaims = claims.filter(
    (claim) => !claim.citationId || !allowed.has(claim.citationId),
  );

  return { ok: invalidClaims.length === 0, invalidClaims };
}
