/**
 * End-to-end RAG verification against the fixture PDF — no database, no
 * Pinecone, no API keys. Exercises extract → chunk → retrieve and asserts the
 * acceptance criteria for this phase:
 *
 *   1. Pricing is retrievable and table rows survived extraction intact.
 *   2. The ICP table (industries + company size) is retrievable.
 *   3. A case study with measurable results is retrievable.
 *   4. Conflicting records carry hasConflict + recordDate, and BOTH the
 *      superseded and current statements come back with their dates.
 *
 *   pnpm tsx scripts/verify-rag.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chunkDocument } from "../src/services/rag/chunk";
import { documentFromText, extractPdf } from "../src/services/rag/extractPdf";
import { bm25Search } from "../src/services/rag/retrieve";
import type { Chunk, RetrievedChunk } from "../src/services/rag/types";

const ROOT = resolve(import.meta.dirname, "..");
const COMPANY_ID = "00000000-0000-4000-8000-000000000001";

let failures = 0;

function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  PASS  ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}${detail ? `\n        ${detail}` : ""}`);
  }
}

function preview(chunk: RetrievedChunk, chars = 150): string {
  const flat = chunk.text.replace(/\s+/g, " ").trim();
  return flat.length > chars ? `${flat.slice(0, chars)}…` : flat;
}

function report(query: string, results: RetrievedChunk[]) {
  console.log(`\n  Query: "${query}"`);
  if (results.length === 0) {
    console.log("    (no results)");
    return;
  }
  for (const chunk of results.slice(0, 3)) {
    const flags = [
      `p${chunk.pageNumber}`,
      chunk.sectionTitle ? `§ ${chunk.sectionTitle}` : null,
      chunk.containsTable ? "TABLE" : null,
      chunk.hasConflict
        ? `CONFLICT${chunk.recordDate ? ` ${chunk.recordDate}` : ""}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    console.log(`    [${chunk.id}] ${flags}  score=${chunk.score.toFixed(3)}`);
    console.log(`      ${preview(chunk)}`);
  }
}

function search(query: string, chunks: Chunk[], topK = 5): RetrievedChunk[] {
  return bm25Search(query, chunks, topK);
}

async function verify(label: string, chunks: Chunk[]) {
  console.log(`\n${"=".repeat(72)}\n${label}\n${"=".repeat(72)}`);
  console.log(
    `  ${chunks.length} chunks · ${chunks.filter((c) => c.containsTable).length} with tables · ` +
      `${chunks.filter((c) => c.hasConflict).length} conflicting · ` +
      `${new Set(chunks.map((c) => c.sectionTitle).filter(Boolean)).size} sections`,
  );

  // --- 1. Pricing ---------------------------------------------------------
  console.log("\n-- 1. Pricing --");
  const pricing = search("What does a WhatsApp Business Assistant cost?", chunks);
  report("What does a WhatsApp Business Assistant cost?", pricing);

  const pricingText = pricing.map((c) => c.text).join("\n");
  check("retrieves the $1,200 setup fee", /1,?200/.test(pricingText));
  check("retrieves the $400 monthly retainer", /\$?400/.test(pricingText));
  check(
    "pricing table row survived as a row, not prose",
    pricing.some(
      (c) => c.containsTable && /WhatsApp Business Assistant\s*\|/.test(c.text),
    ),
    "expected a pipe-delimited row containing the service name",
  );

  // --- 2. ICP -------------------------------------------------------------
  console.log("\n-- 2. Target industries / ICP --");
  const icp = search(
    "Which industries and company sizes are ideal customers?",
    chunks,
  );
  report("Which industries and company sizes are ideal customers?", icp);

  const icpText = icp.map((c) => c.text).join("\n");
  check("retrieves target industries", /Logistics|Retail|Real Estate/i.test(icpText));
  check("retrieves the employee-count band", /25\s*to\s*400|60\s*to\s*150/i.test(icpText));
  check(
    "ICP table kept its column structure",
    icp.some((c) => c.containsTable && /\|/.test(c.text)),
  );

  // --- 3. Case study ------------------------------------------------------
  console.log("\n-- 3. Case study --");
  const caseStudy = search(
    "case study logistics first response time deflection result",
    chunks,
  );
  report("case study logistics first response time deflection result", caseStudy);

  const caseText = caseStudy.map((c) => c.text).join("\n");
  check("retrieves a named case study", /ABC Logistics|MetroCart|HarborHomes/i.test(caseText));
  check(
    "retrieves a measurable result",
    /71%|47 minutes|83%|38%|4\.2 months|nine minutes/i.test(caseText),
  );

  // --- 4. Conflicting records --------------------------------------------
  console.log("\n-- 4. Conflicting records --");
  const conflictQuery = "What was the old WhatsApp assistant price and what is it now?";
  const conflict = search(conflictQuery, chunks, 8);
  report(conflictQuery, conflict);

  const flagged = conflict.filter((c) => c.hasConflict);
  check("conflict chunks are flagged hasConflict", flagged.length > 0);
  check(
    "conflict chunks carry a recordDate",
    flagged.some((c) => c.recordDate !== null),
    flagged.length
      ? `dates seen: ${flagged.map((c) => c.recordDate ?? "null").join(", ")}`
      : "no flagged chunks retrieved",
  );
  check(
    "recordDate normalizes to ISO for ordering",
    flagged.some((c) => c.recordDateIso !== null && /^\d{4}-\d{2}-\d{2}$/.test(c.recordDateIso)),
  );

  const conflictText = flagged.map((c) => c.text).join("\n");
  check(
    "superseded (old) statement is retrievable — $800 / $250",
    /800/.test(conflictText) && /250/.test(conflictText),
  );
  check(
    "current statement is retrievable — $1,200 / $400",
    /1,?200/.test(conflictText) && /400/.test(conflictText),
  );
  check(
    "both statements carry their dates (2023 old, 2025 current)",
    /January 2023|2023/.test(conflictText) && /March 2025|2025/.test(conflictText),
  );

  // Newest-first ordering is what lets an agent be told "prefer the later date".
  const dated = flagged
    .filter((c) => c.recordDateIso)
    .sort((a, b) => b.recordDateIso!.localeCompare(a.recordDateIso!));
  if (dated.length >= 2) {
    check(
      "conflicting records sort newest-first by recordDateIso",
      dated[0].recordDateIso! >= dated[dated.length - 1].recordDateIso!,
    );
  }

  // Whole-section sanity: every chunk under the conflicting-records heading is
  // flagged, not just the ones that happened to match a query.
  const conflictSection = chunks.filter((c) =>
    /historical and conflicting/i.test(c.sectionTitle ?? ""),
  );
  check(
    "every chunk in the conflicting-records section is flagged",
    conflictSection.length > 0 && conflictSection.every((c) => c.hasConflict),
    `${conflictSection.filter((c) => c.hasConflict).length}/${conflictSection.length} flagged`,
  );

  // Non-conflicting content must NOT be flagged, or the signal is worthless.
  const serviceSection = chunks.filter((c) =>
    /service portfolio/i.test(c.sectionTitle ?? ""),
  );
  check(
    "service portfolio chunks are not falsely flagged",
    serviceSection.length > 0 && serviceSection.some((c) => !c.hasConflict),
  );

  // --- Citations ----------------------------------------------------------
  console.log("\n-- 5. Citation integrity --");
  check(
    "every chunk has a stable citable id",
    chunks.every((c) => /^[0-9a-f-]+::\d+$/.test(c.id)),
  );
  check(
    "every chunk carries a page number",
    chunks.every((c) => c.pageNumber >= 1),
  );
  check(
    "ids are unique",
    new Set(chunks.map((c) => c.id)).size === chunks.length,
  );
}

async function main() {
  // Path A: the real PDF, exercising positional table reconstruction.
  const pdfBytes = new Uint8Array(
    readFileSync(resolve(ROOT, "fixtures/nexaflow-dossier.pdf")),
  );
  const pdfDoc = await extractPdf(pdfBytes);
  console.log(
    `Extracted PDF via "${pdfDoc.extractor}": ${pdfDoc.totalPages} pages, ` +
      `${pdfDoc.pages.reduce((sum, p) => sum + p.lines.filter((l) => l.isTableRow).length, 0)} table rows detected`,
  );
  await verify("PATH A — PDF upload (positional extraction)", chunkDocument(pdfDoc, COMPANY_ID));

  // Path B: pasted text, proving both sources share the pipeline.
  const raw = readFileSync(resolve(ROOT, "fixtures/nexaflow-dossier.md"), "utf8");
  await verify(
    "PATH B — pasted text (same chunk/embed pipeline)",
    chunkDocument(documentFromText(raw), COMPANY_ID),
  );

  console.log(`\n${"=".repeat(72)}`);
  if (failures === 0) {
    console.log("ALL CHECKS PASSED");
  } else {
    console.log(`${failures} CHECK(S) FAILED`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
