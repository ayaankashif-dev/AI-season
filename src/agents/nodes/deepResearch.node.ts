import { env, has } from "@/lib/env";
import { db } from "@/services/db";
import { researchEvidence } from "@/services/db/schema";
import type { Lead } from "@/services/db/schema";

export type Evidence = {
  sourceType: "website" | "news" | "tech_signal" | "funding";
  sourceUrl: string | null;
  summary: string;
};

/**
 * Deep research node: for each "potential" lead, gathers 2-4 pieces of
 * evidence via Tavily search. If search results are too thin and
 * ENABLE_PAGE_SCRAPE is true, does a simple fetch-based scrape of the
 * company's homepage/about page.
 *
 * When no Tavily key is available, generates synthetic evidence from the
 * lead's blurb so the pipeline can still complete in demo mode.
 */
export async function deepResearch(lead: Lead): Promise<Evidence[]> {
  const evidence: Evidence[] = [];

  // 1. Try search-based evidence
  if (has.tavily()) {
    const searchResults = await searchForEvidence(lead);
    evidence.push(...searchResults);
  }

  // 2. If evidence is too thin AND page scraping is enabled, scrape the site
  if (evidence.length < 2 && needsPageScrape(lead, evidence)) {
    const scraped = await scrapeCompanySite(lead);
    if (scraped) evidence.push(scraped);
  }

  // 3. Fallback: synthesize evidence from the lead's blurb if we still have nothing
  if (evidence.length === 0) {
    evidence.push(...synthesizeFromBlurb(lead));
  }

  // Persist evidence to DB
  for (const item of evidence) {
    await db.insert(researchEvidence).values({
      leadId: lead.id,
      sourceType: item.sourceType,
      sourceUrl: item.sourceUrl,
      summary: item.summary,
    });
  }

  return evidence;
}

// ---------------------------------------------------------------------------
// Tavily search
// ---------------------------------------------------------------------------

async function searchForEvidence(lead: Lead): Promise<Evidence[]> {
  const queries = [
    `${lead.prospectName} company overview products services`,
    `${lead.prospectName} recent news funding growth`,
  ];

  const results: Evidence[] = [];

  for (const query of queries) {
    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: env.TAVILY_API_KEY,
          query,
          max_results: 3,
          include_answer: true,
          search_depth: "advanced",
        }),
      });

      if (!response.ok) continue;

      const data = (await response.json()) as {
        answer?: string;
        results: Array<{
          title: string;
          url: string;
          content: string;
        }>;
      };

      // Use the AI-generated answer as the primary summary
      if (data.answer) {
        results.push({
          sourceType: query.includes("news") ? "news" : "website",
          sourceUrl: data.results[0]?.url ?? null,
          summary: data.answer.slice(0, 800),
        });
      }

      // Add individual search result summaries
      for (const r of data.results.slice(0, 2)) {
        if (r.content && r.content.length > 50) {
          const sourceType = detectSourceType(r.url, r.content);
          results.push({
            sourceType,
            sourceUrl: r.url,
            summary: `${r.title}: ${r.content}`.slice(0, 600),
          });
        }
      }

      // Cap at 4 pieces of evidence
      if (results.length >= 4) break;
    } catch (error) {
      console.error(`[deepResearch] Search failed for "${query}":`, error);
    }
  }

  return results.slice(0, 4);
}

function detectSourceType(
  url: string,
  content: string,
): "website" | "news" | "tech_signal" | "funding" {
  const lower = (url + " " + content).toLowerCase();
  if (/\b(funding|raised|series [a-e]|investment|valuation)\b/.test(lower))
    return "funding";
  if (/\b(launches?|releases?|announces?|partnership|integrat)\b/.test(lower))
    return "tech_signal";
  if (/\b(news|article|press|report|coverage)\b/.test(lower))
    return "news";
  return "website";
}

// ---------------------------------------------------------------------------
// Page scrape (gated)
// ---------------------------------------------------------------------------

/**
 * Only scrape if:
 * 1. ENABLE_PAGE_SCRAPE is true
 * 2. We have fewer than 2 evidence pieces (search was too thin)
 * 3. The lead has a website URL
 */
function needsPageScrape(lead: Lead, currentEvidence: Evidence[]): boolean {
  return (
    env.ENABLE_PAGE_SCRAPE &&
    currentEvidence.length < 2 &&
    Boolean(lead.website)
  );
}

/**
 * Simple fetch-based scrape of the company homepage. This is a lightweight
 * alternative to a full Playwright scrape — extracts text content from HTML.
 * Swap in Playwright if richer JS-rendered content is needed.
 */
async function scrapeCompanySite(lead: Lead): Promise<Evidence | null> {
  if (!lead.website) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const response = await fetch(lead.website, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; NexaFlowBot/1.0; +https://nexaflow.ai)",
        Accept: "text/html",
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) return null;

    const html = await response.text();
    const textContent = extractTextFromHtml(html);

    if (textContent.length < 100) return null;

    return {
      sourceType: "website",
      sourceUrl: lead.website,
      summary: `Company website content: ${textContent.slice(0, 600)}`,
    };
  } catch (error) {
    console.warn(`[deepResearch] Failed to scrape ${lead.website}:`, error);
    return null;
  }
}

/** Basic HTML-to-text extraction (no Playwright dependency). */
function extractTextFromHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Fallback: synthesize from blurb (demo mode)
// ---------------------------------------------------------------------------

function synthesizeFromBlurb(lead: Lead): Evidence[] {
  if (!lead.blurb) {
    return [
      {
        sourceType: "website",
        sourceUrl: lead.website,
        summary: `${lead.prospectName} is a company in the ${lead.industry ?? "technology"} sector. Further research data unavailable in demo mode.`,
      },
    ];
  }

  const evidence: Evidence[] = [
    {
      sourceType: "website",
      sourceUrl: lead.website,
      summary: `Company overview: ${lead.blurb}`,
    },
  ];

  // Generate a second piece of synthetic evidence from the blurb
  const painPoints = lead.blurb.match(
    /(?:struggle|challenge|difficult|need|lack|bottleneck|overwhelm|stagnate|suffer|miss)[^.!]+[.!]/gi,
  );
  if (painPoints && painPoints.length > 0) {
    evidence.push({
      sourceType: "tech_signal",
      sourceUrl: null,
      summary: `Key pain signals: ${painPoints.join(" ").slice(0, 400)}`,
    });
  }

  return evidence;
}
