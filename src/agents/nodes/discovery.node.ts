import { env, has } from "@/lib/env";
import type { Icp } from "@/services/db/schema";
import seededLeads from "../data/seeded-leads.json";

export type DiscoveredCandidate = {
  name: string;
  website: string | null;
  industry: string | null;
  location: string | null;
  blurb: string;
};

/**
 * Discovery node: searches for candidate companies that match the ICP.
 *
 * DEFAULT path: use seeded fallback data (USE_SEEDED_LEADS=true or no Tavily key).
 * Live path: call Tavily search API, fall back to seeded if results are empty.
 */
export async function discoverCandidates(
  icp: Icp,
): Promise<DiscoveredCandidate[]> {
  // Seeded path is the default — the demo must never depend on live search
  if (env.USE_SEEDED_LEADS || !has.tavily()) {
    return getSeededCandidates();
  }

  try {
    const results = await searchTavily(icp);
    if (results.length === 0) {
      console.warn("[discovery] Tavily returned no results, using seeded data");
      return getSeededCandidates();
    }
    return results;
  } catch (error) {
    console.error("[discovery] Tavily search failed, using seeded data:", error);
    return getSeededCandidates();
  }
}

function getSeededCandidates(): DiscoveredCandidate[] {
  return (seededLeads as Array<{
    name: string;
    website: string;
    industry: string;
    location: string;
    employeeCount: number;
    blurb: string;
  }>).map((s) => ({
    name: s.name,
    website: s.website,
    industry: s.industry,
    location: s.location,
    blurb: s.blurb,
  }));
}

async function searchTavily(icp: Icp): Promise<DiscoveredCandidate[]> {
  const parts: string[] = [];
  if (icp.industry) parts.push(`${icp.industry} companies`);
  if (icp.location) parts.push(`in ${icp.location}`);
  if (icp.companySizeMin || icp.companySizeMax) {
    const min = icp.companySizeMin ?? 1;
    const max = icp.companySizeMax ?? 10000;
    parts.push(`with ${min}-${max} employees`);
  }
  if (icp.specialTarget) parts.push(icp.specialTarget);
  if (parts.length === 0) parts.push("B2B SaaS companies");

  const query = `Find ${parts.join(" ")} that might need sales automation or outreach solutions`;

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: env.TAVILY_API_KEY,
      query,
      max_results: 10,
      include_answer: false,
      search_depth: "basic",
    }),
  });

  if (!response.ok) {
    throw new Error(`Tavily returned ${response.status}: ${await response.text()}`);
  }

  const data = (await response.json()) as {
    results: Array<{
      title: string;
      url: string;
      content: string;
    }>;
  };

  return data.results.map((r) => ({
    name: r.title.split(" - ")[0].split(" | ")[0].trim(),
    website: r.url,
    industry: icp.industry,
    location: icp.location,
    blurb: r.content.slice(0, 300),
  }));
}
