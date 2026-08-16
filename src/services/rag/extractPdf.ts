import type { ExtractedDocument, ExtractedLine, ExtractedPage } from "./types";

/**
 * PDF text extraction, isolated behind a provider boundary.
 *
 * The default provider reconstructs lines and table columns from pdf.js text
 * items using their x/y coordinates and font sizes — the same block/line
 * strategy PyMuPDF's `get_text("blocks")` uses, and the reason a pricing or ICP
 * table survives as rows instead of collapsing into a paragraph. A naive text
 * dump (`pdf-parse`) mangles exactly those pages.
 *
 * If a true PyMuPDF-quality extractor is ever needed, set PDF_EXTRACT_SERVICE_URL
 * to a Python microservice speaking the same JSON contract; nothing downstream
 * of this file changes.
 */

export type PdfExtractor = {
  name: string;
  extract(data: Uint8Array): Promise<ExtractedDocument>;
};

/** Fragments within this many PDF units of each other sit on the same line. */
const LINE_TOLERANCE = 2.4;
/** A horizontal gap this many multiples of font size implies a column break. */
const COLUMN_GAP_RATIO = 1.6;
/** A line this much larger than body text is treated as a heading. */
const HEADING_SIZE_RATIO = 1.14;

type Fragment = {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/** Groups fragments whose baselines are within tolerance into single lines. */
function groupIntoLines(fragments: Fragment[]): Fragment[][] {
  const sorted = [...fragments].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Fragment[][] = [];

  for (const fragment of sorted) {
    const current = lines[lines.length - 1];
    if (current && Math.abs(current[0].y - fragment.y) <= LINE_TOLERANCE) {
      current.push(fragment);
    } else {
      lines.push([fragment]);
    }
  }

  for (const line of lines) line.sort((a, b) => a.x - b.x);
  return lines;
}

/**
 * Splits a line into cells wherever the horizontal gap between fragments is
 * wide relative to the font size. Two or more cells means a table row.
 */
function splitIntoCells(line: Fragment[]): string[] {
  const cells: string[] = [];
  let buffer = line[0].str;

  for (let i = 1; i < line.length; i++) {
    const previous = line[i - 1];
    const fragment = line[i];
    const gap = fragment.x - (previous.x + previous.width);
    const threshold = Math.max(previous.fontSize, 6) * COLUMN_GAP_RATIO;

    if (gap > threshold) {
      cells.push(buffer.trim());
      buffer = fragment.str;
    } else {
      // Re-insert the space pdf.js drops between fragments of the same word run.
      const needsSpace = gap > 0.6 && !buffer.endsWith(" ");
      buffer += (needsSpace ? " " : "") + fragment.str;
    }
  }

  cells.push(buffer.trim());
  return cells.filter((cell) => cell.length > 0);
}

function buildLine(line: Fragment[], bodyFontSize: number): ExtractedLine {
  const cells = splitIntoCells(line);
  const fontSize = median(line.map((f) => f.fontSize));
  const text = cells.join(" ");
  const isTableRow = cells.length >= 2;

  // Headings are short, larger than body text or fully uppercase, and — since a
  // table row is also short and wide — never multi-cell.
  const isHeading =
    !isTableRow &&
    text.length > 0 &&
    text.length <= 90 &&
    (fontSize >= bodyFontSize * HEADING_SIZE_RATIO ||
      (/^[A-Z0-9][A-Z0-9\s&/,'’\-.:()]+$/.test(text) && text.length >= 4)) &&
    !text.endsWith(".");

  return {
    text,
    y: line[0].y,
    x: line[0].x,
    fontSize,
    cells: isTableRow ? cells : undefined,
    isTableRow,
    isHeading,
  };
}

/** Renders a page's lines, keeping table rows pipe-delimited. */
export function renderPageText(lines: ExtractedLine[]): string {
  return lines
    .map((line) =>
      line.isTableRow && line.cells ? line.cells.join(" | ") : line.text,
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Default extractor: pdf.js text items, reconstructed positionally. */
export const pdfjsExtractor: PdfExtractor = {
  name: "pdfjs-positional",
  async extract(data: Uint8Array): Promise<ExtractedDocument> {
    const { extractTextItems, getDocumentProxy, getMeta } = await import(
      "unpdf"
    );

    const pdf = await getDocumentProxy(data);
    const { totalPages, items } = await extractTextItems(pdf);

    let title: string | undefined;
    try {
      const meta = await getMeta(pdf);
      title = meta.info?.Title || undefined;
    } catch {
      // Metadata is optional — a PDF without it must still ingest.
    }

    const pages: ExtractedPage[] = items.map((pageItems, index) => {
      const fragments: Fragment[] = pageItems
        .filter((item) => item.str && item.str.trim().length > 0)
        .map((item) => ({
          str: item.str,
          x: item.x,
          y: item.y,
          width: item.width,
          fontSize: item.fontSize || item.height || 10,
        }));

      if (fragments.length === 0) {
        return { pageNumber: index + 1, lines: [], text: "" };
      }

      // Body size is the page's most common font size, so headings stand out
      // even in documents that use an unusual base size.
      const bodyFontSize = median(fragments.map((f) => f.fontSize)) || 10;
      const lines = groupIntoLines(fragments).map((line) =>
        buildLine(line, bodyFontSize),
      );

      return {
        pageNumber: index + 1,
        lines,
        text: renderPageText(lines),
      };
    });

    return { pages, totalPages, extractor: pdfjsExtractor.name, title };
  },
};

/**
 * Escape hatch: POSTs the PDF to an external service (e.g. a PyMuPDF
 * microservice) that returns the same ExtractedDocument JSON. Enabled only when
 * PDF_EXTRACT_SERVICE_URL is set.
 */
export const microserviceExtractor: PdfExtractor = {
  name: "external-service",
  async extract(data: Uint8Array): Promise<ExtractedDocument> {
    const url = process.env.PDF_EXTRACT_SERVICE_URL;
    if (!url) throw new Error("PDF_EXTRACT_SERVICE_URL is not set");

    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: Buffer.from(data),
    });

    if (!response.ok) {
      throw new Error(
        `PDF extract service returned ${response.status} ${response.statusText}`,
      );
    }

    const payload = (await response.json()) as ExtractedDocument;
    return { ...payload, extractor: microserviceExtractor.name };
  },
};

export function selectExtractor(): PdfExtractor {
  return process.env.PDF_EXTRACT_SERVICE_URL
    ? microserviceExtractor
    : pdfjsExtractor;
}

/**
 * Extracts a PDF, falling back to the in-process extractor if an external
 * service is configured but unreachable — a broken microservice must not take
 * the ingestion pipeline down with it.
 */
export async function extractPdf(data: Uint8Array): Promise<ExtractedDocument> {
  const extractor = selectExtractor();
  try {
    return await extractor.extract(data);
  } catch (error) {
    if (extractor.name === microserviceExtractor.name) {
      console.warn(
        "[rag:extractPdf] external service failed, falling back to pdfjs",
        error,
      );
      return pdfjsExtractor.extract(data);
    }
    throw error;
  }
}

/** Wraps pasted text in the same ExtractedDocument shape the chunker expects. */
export function documentFromText(raw: string): ExtractedDocument {
  const normalized = raw.replace(/\r\n/g, "\n").trim();

  // Pasted text has no real pages; split on form feeds or long rule lines so a
  // multi-section paste still gets sensible page numbers for citations.
  const pageTexts = normalized
    .split(/\f|\n\s*(?:-{5,}|={5,}|_{5,})\s*\n/g)
    .map((page) => page.trim())
    .filter((page) => page.length > 0);

  const pages: ExtractedPage[] = (pageTexts.length ? pageTexts : [""]).map(
    (pageText, index) => {
      const lines: ExtractedLine[] = pageText.split("\n").map((rawLine) => {
        const text = rawLine.trim();
        const cells = text.includes("|")
          ? text
              .split("|")
              .map((cell) => cell.trim())
              .filter(Boolean)
          : undefined;
        const isTableRow = Boolean(cells && cells.length >= 2);

        return {
          text: isTableRow && cells ? cells.join(" ") : text,
          y: 0,
          x: 0,
          fontSize: 10,
          cells: isTableRow ? cells : undefined,
          isTableRow,
          isHeading:
            !isTableRow &&
            text.length > 0 &&
            text.length <= 90 &&
            (/^#{1,6}\s/.test(rawLine) ||
              (/^[A-Z0-9][A-Z0-9\s&/,'’\-.:()]+$/.test(text) &&
                text.length >= 4) ||
              /^\d+(\.\d+)*\s+\S/.test(text)),
        };
      });

      return {
        pageNumber: index + 1,
        lines,
        text: renderPageText(lines),
      };
    },
  );

  return { pages, totalPages: pages.length, extractor: "pasted-text" };
}
