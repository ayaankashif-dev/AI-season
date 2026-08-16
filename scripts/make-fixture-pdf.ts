/**
 * Renders the dossier fixture into a real multi-page PDF, laying tables out as
 * positioned columns (not tab-separated text). This is what makes the extractor
 * test meaningful: a PDF whose tables are only recoverable from x/y geometry,
 * exactly like the real dossier.
 *
 *   pnpm tsx scripts/make-fixture-pdf.ts
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const ROOT = resolve(import.meta.dirname, "..");
const SOURCE = resolve(ROOT, "fixtures/nexaflow-dossier.md");
const OUTPUT = resolve(ROOT, "fixtures/nexaflow-dossier.pdf");

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 54;
const BODY_SIZE = 10;
const HEADING_SIZE = 14;
const LINE_HEIGHT = 14;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

function isHeading(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= 90 &&
    /^[A-Z0-9][A-Z0-9\s&/,'’\-.:()]+$/.test(trimmed) &&
    !trimmed.endsWith(".")
  );
}

async function main() {
  const raw = readFileSync(SOURCE, "utf8").replace(/\r\n/g, "\n");
  const pdf = await PDFDocument.create();
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let cursorY = PAGE_HEIGHT - MARGIN;

  const newPage = () => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    cursorY = PAGE_HEIGHT - MARGIN;
  };

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < MARGIN) newPage();
  };

  /** Wraps prose to the content width, measuring with the real font metrics. */
  const drawParagraph = (text: string, size: number, font: typeof body) => {
    const words = text.split(/\s+/).filter(Boolean);
    let line = "";

    const flush = () => {
      if (!line) return;
      ensureSpace(LINE_HEIGHT);
      page.drawText(line, {
        x: MARGIN,
        y: cursorY,
        size,
        font,
        color: rgb(0.1, 0.1, 0.12),
      });
      cursorY -= LINE_HEIGHT;
      line = "";
    };

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > CONTENT_WIDTH) {
        flush();
        line = word;
      } else {
        line = candidate;
      }
    }
    flush();
  };

  /**
   * Draws a table as absolutely-positioned cells. There are no delimiters in
   * the output — column structure exists only as horizontal whitespace, which
   * is precisely what the positional extractor has to recover.
   *
   * Column widths are sized to their widest cell plus a fixed gap. The gap
   * must clear the extractor's column-break threshold (fontSize * 1.6) or the
   * two cells fuse into one — so it is computed from that same formula rather
   * than an arbitrary constant.
   */
  const TABLE_FONT_SIZE = 9;
  const COLUMN_GAP = TABLE_FONT_SIZE * 1.6 + 6; // clears the extractor's threshold with margin

  const drawTable = (rows: string[][]) => {
    const columnCount = Math.max(...rows.map((row) => row.length));

    const naturalWidths = Array.from({ length: columnCount }, (_, col) =>
      Math.max(
        ...rows.map((row) =>
          bold.widthOfTextAtSize(row[col] ?? "", TABLE_FONT_SIZE),
        ),
      ),
    );

    // Scale down proportionally if the natural layout would overflow the page
    // — the last column has no trailing gap, so it is excluded from that sum.
    const totalNeeded =
      naturalWidths.reduce((sum, w) => sum + w, 0) +
      COLUMN_GAP * (columnCount - 1);
    const scale = totalNeeded > CONTENT_WIDTH ? CONTENT_WIDTH / totalNeeded : 1;

    const columnX: number[] = [];
    let cursorX = MARGIN;
    for (let col = 0; col < columnCount; col++) {
      columnX.push(cursorX);
      cursorX += naturalWidths[col] * scale + COLUMN_GAP * scale;
    }

    rows.forEach((row, rowIndex) => {
      ensureSpace(LINE_HEIGHT + 4);
      const font = rowIndex === 0 ? bold : body;

      row.forEach((cell, columnIndex) => {
        page.drawText(cell, {
          x: columnX[columnIndex],
          y: cursorY,
          size: TABLE_FONT_SIZE,
          font,
          color: rgb(0.1, 0.1, 0.12),
        });
      });

      cursorY -= LINE_HEIGHT;
    });

    cursorY -= 6;
  };

  const sections = raw.split(/\n\s*-{5,}\s*\n/g);

  sections.forEach((section, index) => {
    if (index > 0) newPage();

    const lines = section.split("\n");
    let tableBuffer: string[][] = [];
    let proseBuffer: string[] = [];

    const flushTable = () => {
      if (tableBuffer.length === 0) return;
      drawTable(tableBuffer);
      tableBuffer = [];
    };

    const flushProse = () => {
      if (proseBuffer.length === 0) return;
      drawParagraph(proseBuffer.join(" "), BODY_SIZE, body);
      cursorY -= 6;
      proseBuffer = [];
    };

    for (const line of lines) {
      const trimmed = line.trim();

      if (!trimmed) {
        flushProse();
        flushTable();
        continue;
      }

      if (trimmed.includes("|")) {
        flushProse();
        tableBuffer.push(trimmed.split("|").map((cell) => cell.trim()));
        continue;
      }

      if (isHeading(trimmed)) {
        flushProse();
        flushTable();
        ensureSpace(HEADING_SIZE + 10);
        page.drawText(trimmed, {
          x: MARGIN,
          y: cursorY,
          size: HEADING_SIZE,
          font: bold,
          color: rgb(0.05, 0.05, 0.08),
        });
        cursorY -= HEADING_SIZE + 8;
        continue;
      }

      flushTable();
      proseBuffer.push(trimmed);
    }

    flushProse();
    flushTable();
  });

  const bytes = await pdf.save();
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, bytes);

  console.log(
    `Wrote ${OUTPUT} — ${pdf.getPageCount()} pages, ${(bytes.length / 1024).toFixed(1)} KB`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
