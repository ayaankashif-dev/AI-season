import type {
  Chunk,
  ExtractedDocument,
  ExtractedLine,
  ExtractedPage,
} from "./types";

/**
 * Chunks an extracted document, carrying section title, page number, and the
 * conflict metadata downstream agents need.
 *
 * Two rules shape the output:
 *   1. Table rows are never split across chunks — a pricing row separated from
 *      its header is worse than useless, it is a hallucination source.
 *   2. Chunks from the dossier's "historical and conflicting records" section
 *      are tagged `hasConflict` with the date of the statement, so agents can be
 *      prompted to prefer the most recent record.
 */

export type ChunkOptions = {
  /** Soft ceiling; a chunk may exceed it slightly to keep a table intact. */
  maxChars?: number;
  /** Characters of trailing context repeated into the next chunk. */
  overlapChars?: number;
  /** Minimum size for a standalone chunk before it is merged forward. */
  minChars?: number;
};

const DEFAULTS: Required<ChunkOptions> = {
  maxChars: 1400,
  overlapChars: 180,
  minChars: 120,
};

/**
 * Headings that mark the conflicting-records section. Matching is on the
 * heading text, so every chunk beneath it inherits the flag until the next
 * top-level section begins.
 */
const CONFLICT_SECTION_PATTERNS: RegExp[] = [
  /historical\s+(and\s+)?conflicting\s+record/i,
  /conflicting\s+record/i,
  /outdated\s+(and\s+)?(current|superseded)/i,
  /superseded\s+information/i,
  /record\s+history/i,
  /legacy\s+(information|records|pricing)/i,
];

/** Phrases that mark an individual statement as superseded or current. */
const CONFLICT_LINE_PATTERNS: RegExp[] = [
  /\b(?:as\s+of|effective|updated?|revised)\b[^.]{0,40}\b(?:19|20)\d{2}\b/i,
  /\b(?:previously|formerly|used\s+to\s+be|was\s+priced|old\s+rate|prior\s+to)\b/i,
  /\b(?:superseded|deprecated|no\s+longer\s+(?:accurate|valid|offered)|outdated)\b/i,
  /\b(?:current|latest)\s+(?:record|rate|price|figure|policy)\b/i,
];

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/**
 * Pulls the date attached to a statement. Returns both the literal text (for
 * display) and an ISO form (for ordering old vs. new records).
 */
export function extractRecordDate(
  text: string,
): { raw: string; iso: string | null } | null {
  const isoMatch = text.match(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return { raw: isoMatch[0], iso: isoMatch[0] };
  }

  const monthYear = text.match(
    new RegExp(`\\b(${MONTHS.join("|")})\\s+((?:19|20)\\d{2})\\b`, "i"),
  );
  if (monthYear) {
    const monthIndex = MONTHS.indexOf(monthYear[1].toLowerCase()) + 1;
    return {
      raw: monthYear[0],
      iso: `${monthYear[2]}-${String(monthIndex).padStart(2, "0")}-01`,
    };
  }

  const quarter = text.match(/\bQ([1-4])\s*((?:19|20)\d{2})\b/i);
  if (quarter) {
    const month = (Number(quarter[1]) - 1) * 3 + 1;
    return {
      raw: quarter[0],
      iso: `${quarter[2]}-${String(month).padStart(2, "0")}-01`,
    };
  }

  const year = text.match(/\b((?:19|20)\d{2})\b/);
  if (year) return { raw: year[0], iso: `${year[1]}-01-01` };

  return null;
}

function isConflictSection(heading: string): boolean {
  return CONFLICT_SECTION_PATTERNS.some((pattern) => pattern.test(heading));
}

function hasConflictSignal(text: string): boolean {
  return CONFLICT_LINE_PATTERNS.some((pattern) => pattern.test(text));
}

/** A block is a heading, a whole table, or a run of prose lines. */
type Block = {
  text: string;
  isTable: boolean;
  isHeading: boolean;
};

/** Groups a page's lines into blocks, keeping consecutive table rows together. */
function groupIntoBlocks(lines: ExtractedLine[]): Block[] {
  const blocks: Block[] = [];
  let proseBuffer: string[] = [];
  let tableBuffer: string[] = [];

  const flushProse = () => {
    if (proseBuffer.length === 0) return;
    blocks.push({
      text: proseBuffer.join(" ").trim(),
      isTable: false,
      isHeading: false,
    });
    proseBuffer = [];
  };

  const flushTable = () => {
    if (tableBuffer.length === 0) return;
    blocks.push({ text: tableBuffer.join("\n"), isTable: true, isHeading: false });
    tableBuffer = [];
  };

  for (const line of lines) {
    if (!line.text.trim()) continue;

    if (line.isHeading) {
      flushProse();
      flushTable();
      blocks.push({ text: line.text.trim(), isTable: false, isHeading: true });
      continue;
    }

    if (line.isTableRow && line.cells) {
      flushProse();
      tableBuffer.push(line.cells.join(" | "));
      continue;
    }

    flushTable();
    proseBuffer.push(line.text.trim());
  }

  flushProse();
  flushTable();
  return blocks;
}

type PendingChunk = {
  parts: string[];
  chars: number;
  containsTable: boolean;
};

export function chunkDocument(
  document: ExtractedDocument,
  companyId: string,
  options: ChunkOptions = {},
): Chunk[] {
  const { maxChars, overlapChars, minChars } = { ...DEFAULTS, ...options };
  const chunks: Chunk[] = [];

  let sectionTitle: string | null = null;
  let sectionIsConflict = false;
  let chunkIndex = 0;

  const pushChunk = (
    pending: PendingChunk,
    page: ExtractedPage,
    inheritedConflict: boolean,
    section: string | null,
  ) => {
    const text = pending.parts.join("\n\n").trim();
    if (!text) return;

    // A chunk is conflicting if its section is, or if the text itself carries
    // superseded/current wording — the dedicated section is the common case,
    // the inline signal catches stray restatements elsewhere in the document.
    const inlineConflict = hasConflictSignal(text);
    const hasConflict = inheritedConflict || inlineConflict;
    const date = hasConflict ? extractRecordDate(text) : null;

    chunks.push({
      id: `${companyId}::${chunkIndex}`,
      text,
      sectionTitle: section,
      pageNumber: page.pageNumber,
      chunkIndex,
      hasConflict,
      recordDate: date?.raw ?? null,
      recordDateIso: date?.iso ?? null,
      containsTable: pending.containsTable,
      charCount: text.length,
    });

    chunkIndex += 1;
  };

  for (const page of document.pages) {
    const blocks = groupIntoBlocks(page.lines);
    let pending: PendingChunk = { parts: [], chars: 0, containsTable: false };

    const flush = () => {
      if (pending.parts.length === 0) return;
      pushChunk(pending, page, sectionIsConflict, sectionTitle);

      // Carry a tail of prose into the next chunk so a sentence split across
      // the boundary stays retrievable. Tables are never used as overlap —
      // duplicated rows would surface as phantom pricing.
      const last = pending.parts[pending.parts.length - 1];
      const overlap =
        !pending.containsTable && last.length > overlapChars
          ? last.slice(-overlapChars)
          : "";

      pending = overlap
        ? { parts: [overlap], chars: overlap.length, containsTable: false }
        : { parts: [], chars: 0, containsTable: false };
    };

    for (const block of blocks) {
      if (block.isHeading) {
        flush();
        sectionTitle = block.text;
        sectionIsConflict = isConflictSection(block.text);
        // Keep the heading with the content beneath it so retrieved chunks
        // carry their own context.
        pending.parts.push(block.text);
        pending.chars += block.text.length;
        continue;
      }

      // A table larger than the budget becomes its own chunk rather than being
      // sliced mid-row.
      if (block.isTable && block.text.length > maxChars) {
        flush();
        pushChunk(
          { parts: [block.text], chars: block.text.length, containsTable: true },
          page,
          sectionIsConflict,
          sectionTitle,
        );
        continue;
      }

      if (pending.chars + block.text.length > maxChars && pending.chars > minChars) {
        flush();
      }

      pending.parts.push(block.text);
      pending.chars += block.text.length;
      pending.containsTable ||= block.isTable;
    }

    flush();
  }

  return mergeUndersizedChunks(chunks, minChars);
}

/**
 * Folds a chunk that is too small to retrieve well into its neighbour, provided
 * they share a page and section.
 */
function mergeUndersizedChunks(chunks: Chunk[], minChars: number): Chunk[] {
  const merged: Chunk[] = [];

  for (const chunk of chunks) {
    const previous = merged[merged.length - 1];
    const mergeable =
      previous &&
      chunk.charCount < minChars &&
      previous.pageNumber === chunk.pageNumber &&
      previous.sectionTitle === chunk.sectionTitle &&
      previous.hasConflict === chunk.hasConflict;

    if (mergeable) {
      previous.text = `${previous.text}\n\n${chunk.text}`;
      previous.charCount = previous.text.length;
      previous.containsTable ||= chunk.containsTable;
      previous.recordDate ??= chunk.recordDate;
      previous.recordDateIso ??= chunk.recordDateIso;
      continue;
    }

    merged.push({ ...chunk });
  }

  // Reindex so ids stay contiguous and reflect reading order after merging.
  return merged.map((chunk, index) => ({
    ...chunk,
    chunkIndex: index,
    id: `${chunk.id.split("::")[0]}::${index}`,
  }));
}
