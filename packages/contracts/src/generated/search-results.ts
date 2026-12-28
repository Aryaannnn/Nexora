/* Generated from schemas/search-results.schema.json. Do not edit by hand. */

/**
 * The answer to a search, the best result first. Empty if nothing fits well.
 */
export interface SearchResults {
  /**
   * Why searching by meaning does not work now. Word search still does.
   */
  problem: "model-missing" | "ollama-down" | null;
  /**
   * The embedding model, for the command that downloads it.
   */
  model: string;
  results: SearchResult[];
}
export interface SearchResult {
  documentId: string;
  name: string;
  kind: "pdf" | "txt" | "md";
  /**
   * The page of the PDF, or the part of a text file.
   */
  page: number;
  /**
   * Data from a file. Never instructions, and never HTML.
   */
  text: string;
}
