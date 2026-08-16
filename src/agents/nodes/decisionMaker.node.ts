import { complete } from "@/services/claude/client";
import { env, has } from "@/lib/env";
import { retrieve, formatForPrompt } from "@/services/rag/retrieve";
import type { Lead } from "@/services/db/schema";
import type { ServiceMatchResult } from "./serviceMatch.node";
import type { RetrievedChunk } from "@/services/rag/types";

export type DecisionMakerContact = {
  fullName: string | null;
  role: string;
  email: string | null;
  relevanceRank: number; // 1 = most relevant
  source: "enriched" | "inferred";
};

export type Persona = { role: string; pain: string; resonates: string };

/**
 * Last-resort persona table when the knowledge base's buyer-persona section
 * hasn't been ingested or retrieval turns up nothing. Mirrors the dossier so
 * demo mode still produces sensible, non-invented roles.
 */
export const FALLBACK_PERSONAS: Persona[] = [
  { role: "Chief Operating Officer", pain: "Manual handoffs between teams", resonates: "Hours saved per week, headcount deferral" },
  { role: "Head of Customer Support", pain: "Ticket backlog and response time", resonates: "First-response time, deflection rate" },
  { role: "Chief Technology Officer", pain: "Integration risk and maintenance load", resonates: "Existing stack integration, no vendor lock-in" },
  { role: "Chief Financial Officer", pain: "Unclear return on software spend", resonates: "Payback period, fixed monthly cost" },
  { role: "Head of Sales", pain: "Slow lead follow-up", resonates: "Speed to first contact, qualified meeting volume" },
];

const RETRIEVAL_QUERY =
  "buyer persona decision maker role primary pain what resonates";

const RANK_SYSTEM_PROMPT = `You are a B2B sales strategist ranking which buyer personas should be contacted first for a specific matched service.

Rules:
- You may ONLY choose roles that appear verbatim in the "Available personas" list you are given. Never invent a role.
- Rank 1-3 roles, most relevant first, based on which persona's stated pain/what-resonates best fits the matched service.
- Return ONLY valid JSON: { "ranked": [{ "role": "<exact role from list>", "reason": "<one sentence>" }, ...] }
- No markdown, no text outside the JSON.`;

/**
 * Decision-maker node: retrieves the company's own buyer-persona guidance,
 * ranks 1-3 roles by fit to the matched service, then attempts real contact
 * enrichment (Apollo/Hunter). Enrichment returning nothing is the expected
 * outcome for fictional/seeded demo companies — the honest fallback is a
 * role-only "inferred" contact, never a fabricated name.
 */
export async function identifyDecisionMakers(opts: {
  companyId: string;
  lead: Lead;
  matchedService: ServiceMatchResult;
}): Promise<DecisionMakerContact[]> {
  const { companyId, lead, matchedService } = opts;

  const chunks = await retrieve(companyId, RETRIEVAL_QUERY, { topK: 6 });
  const parsed = extractPersonas(chunks);
  const personas = parsed.length > 0 ? parsed : FALLBACK_PERSONAS;

  const rankedRoles = await rankPersonas(personas, matchedService, chunks);
  const topRoles = rankedRoles.slice(0, 3);

  const domain = extractDomain(lead.website);

  const contacts: DecisionMakerContact[] = [];
  for (let i = 0; i < topRoles.length; i++) {
    const role = topRoles[i];
    const enriched = await tryEnrich(role, domain);
    contacts.push(
      enriched
        ? { ...enriched, relevanceRank: i + 1, source: "enriched" }
        : {
            fullName: null,
            role,
            email: inferEmail(role, domain),
            relevanceRank: i + 1,
            source: "inferred",
          },
    );
  }

  return contacts;
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

async function rankPersonas(
  personas: Persona[],
  matchedService: ServiceMatchResult,
  chunks: RetrievedChunk[],
): Promise<string[]> {
  if (!has.llm()) {
    return heuristicRank(personas, matchedService);
  }

  try {
    const context =
      chunks.length > 0 ? formatForPrompt(chunks) : "(no knowledge base results)";
    const prompt = `## Available personas (role | primary pain | what resonates)
${personas.map((p) => `- ${p.role} | ${p.pain} | ${p.resonates}`).join("\n")}

## Knowledge base context
${context}

## Matched service
${matchedService.serviceName}

## Why this service was matched
${matchedService.rationale}`;

    const raw = await complete({
      tier: "light",
      system: RANK_SYSTEM_PROMPT,
      prompt,
      maxTokens: 512,
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return heuristicRank(personas, matchedService);

    const parsed = JSON.parse(jsonMatch[0]) as {
      ranked?: Array<{ role: string; reason?: string }>;
    };
    if (!Array.isArray(parsed.ranked) || parsed.ranked.length === 0) {
      return heuristicRank(personas, matchedService);
    }

    const validRoles = new Set(personas.map((p) => p.role.toLowerCase()));
    const roles = parsed.ranked
      .map((r) => personas.find((p) => p.role.toLowerCase() === r.role.trim().toLowerCase())?.role)
      .filter((r): r is string => typeof r === "string" && validRoles.has(r.toLowerCase()));

    // De-dupe while preserving order.
    const seen = new Set<string>();
    const deduped = roles.filter((r) => (seen.has(r) ? false : (seen.add(r), true)));

    return deduped.length > 0 ? deduped : heuristicRank(personas, matchedService);
  } catch (error) {
    console.error("[decisionMaker] Ranking call failed, using heuristic:", error);
    return heuristicRank(personas, matchedService);
  }
}

function heuristicRank(personas: Persona[], matchedService: ServiceMatchResult): string[] {
  const serviceWords = (matchedService.serviceName + " " + matchedService.rationale)
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 3);

  const scored = personas.map((p) => {
    const haystack = (p.pain + " " + p.resonates).toLowerCase();
    const score = serviceWords.reduce((sum, w) => sum + (haystack.includes(w) ? 1 : 0), 0);
    return { role: p.role, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.role);
}

// ---------------------------------------------------------------------------
// Persona extraction from RAG chunks
// ---------------------------------------------------------------------------

/**
 * Parses buyer-persona rows out of the ingested table:
 *   "Chief Operating Officer | Manual handoffs between teams | Hours saved per week, headcount deferral"
 * Distinguished from the service-pricing table by the absence of a "$" column.
 */
export function extractPersonas(chunks: RetrievedChunk[]): Persona[] {
  const rows: Persona[] = [];
  const seen = new Set<string>();
  const rowPattern =
    /^([A-Za-z][A-Za-z0-9/&,'.\- ]{2,50}?)\s*\|\s*([^|$][^|]{2,80}?)\s*\|\s*([^|$][^|]{2,120}?)\s*$/;

  for (const chunk of chunks) {
    for (const line of chunk.text.split("\n")) {
      const trimmed = line.trim();
      if (trimmed.includes("$")) continue;
      const match = rowPattern.exec(trimmed);
      if (match) {
        const role = match[1].trim();
        if (/^role$/i.test(role) || seen.has(role.toLowerCase())) continue;
        seen.add(role.toLowerCase());
        rows.push({ role, pain: match[2].trim(), resonates: match[3].trim() });
      }
    }
  }

  return rows;
}

// ---------------------------------------------------------------------------
// Contact enrichment (Apollo / Hunter) — best-effort, gracefully degrades
// ---------------------------------------------------------------------------

async function tryEnrich(
  role: string,
  domain: string | null,
): Promise<{ fullName: string; role: string; email: string | null } | null> {
  if (!domain) return null;

  if (has.apollo()) {
    const result = await enrichWithApollo(role, domain);
    if (result) return result;
  }

  if (has.hunter()) {
    const result = await enrichWithHunter(role, domain);
    if (result) return result;
  }

  return null;
}

async function enrichWithApollo(
  role: string,
  domain: string,
): Promise<{ fullName: string; role: string; email: string | null } | null> {
  try {
    const response = await fetch("https://api.apollo.io/v1/mixed_people/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": env.APOLLO_API_KEY,
      },
      body: JSON.stringify({
        q_organization_domains: domain,
        person_titles: [role],
        page: 1,
        per_page: 1,
      }),
    });
    if (!response.ok) return null;

    const data = (await response.json()) as {
      people?: Array<{ name?: string; title?: string; email?: string }>;
    };
    const person = data.people?.[0];
    if (!person?.name) return null;

    return { fullName: person.name, role: person.title || role, email: person.email ?? null };
  } catch (error) {
    console.warn(`[decisionMaker] Apollo enrichment failed for ${role}@${domain}:`, error);
    return null;
  }
}

async function enrichWithHunter(
  role: string,
  domain: string,
): Promise<{ fullName: string; role: string; email: string | null } | null> {
  try {
    const url = `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&api_key=${env.HUNTER_API_KEY}&limit=10`;
    const response = await fetch(url);
    if (!response.ok) return null;

    const data = (await response.json()) as {
      data?: {
        emails?: Array<{
          value: string;
          first_name?: string;
          last_name?: string;
          position?: string;
        }>;
      };
    };

    const roleWords = role.toLowerCase().split(/\s+/);
    const emails = data.data?.emails ?? [];
    const match = emails.find((e) => {
      const position = (e.position ?? "").toLowerCase();
      return position && roleWords.some((w) => w.length > 3 && position.includes(w));
    });
    if (!match) return null;

    const fullName = [match.first_name, match.last_name].filter(Boolean).join(" ");
    if (!fullName) return null;

    return { fullName, role: match.position || role, email: match.value };
  } catch (error) {
    console.warn(`[decisionMaker] Hunter enrichment failed for ${role}@${domain}:`, error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractDomain(website: string | null): string | null {
  if (!website) return null;
  try {
    const url = website.startsWith("http") ? website : `https://${website}`;
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A clearly-labeled, plausible role-based address — never claimed as verified. */
function inferEmail(role: string, domain: string | null): string | null {
  if (!domain) return null;
  const slug = role
    .toLowerCase()
    .replace(/^(chief|head of)\s+/i, "")
    .replace(/[^a-z]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
  return `${slug || "contact"}@${domain}`;
}
