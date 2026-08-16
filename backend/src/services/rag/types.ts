/** Shared shapes for the RAG pipeline: extract → chunk → embed → retrieve. */

/** One reconstructed line of a page, with its layout metrics preserved. */
export type ExtractedLine = {
  text: string;
  /** Vertical position in PDF space (origin bottom-left); higher = nearer the top. */
  y: number;
  /** Left edge of the first fragment on the line. */
  x: number;
  /** Median font size across the line's fragments. */
  fontSize: number;
  /** Column cell values when the line was detected as a table row. */
  cells?: string[];
  isTableRow: boolean;
  /** Heuristically classified as a section heading. */
  isHeading: boolean;
};

export type ExtractedPage = {
  pageNumber: number;
  lines: ExtractedLine[];
  /**
   * Page text with tables rendered as pipe-delimited rows, so a pricing or ICP
   * table survives as semi-structured text instead of collapsing into prose.
   */
  text: string;
};

export type ExtractedDocument = {
  pages: ExtractedPage[];
  totalPages: number;
  /** Which extractor produced this — useful when debugging a bad ingestion. */
  extractor: string;
  title?: string;
};

export type ChunkMetadata = {
  sectionTitle: string | null;
  pageNumber: number;
  chunkIndex: number;
  hasConflict: boolean;
  /** Date as written in the source, e.g. "March 2024". */
  recordDate: string | null;
  /** Normalized to YYYY-MM-DD for ordering conflicting records. */
  recordDateIso: string | null;
  containsTable: boolean;
  charCount: number;
};

export type Chunk = ChunkMetadata & {
  /** Stable vector id: `${companyId}::${chunkIndex}`. */
  id: string;
  text: string;
};

/** A chunk returned by retrieval, with its relevance score and citation data. */
export type RetrievedChunk = Chunk & {
  score: number;
  /** How the match was found — vectors when embeddings exist, else lexical. */
  matchedBy: "vector" | "lexical";
};

export type EmbeddingProvider = "gemini" | "pinecone" | "voyage" | "none";
export type VectorBackend = "pinecone" | "local";
