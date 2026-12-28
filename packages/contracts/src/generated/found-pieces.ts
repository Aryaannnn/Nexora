/* Generated from schemas/found-pieces.schema.json. Do not edit by hand. */

/**
 * The best pieces of text, the best one first. Empty if nothing fits well.
 */
export interface FoundPieces {
  /**
   * Why searching by meaning does not work now. Word search still does.
   */
  problem: "model-missing" | "ollama-down" | null;
  /**
   * The embedding model, for the command that downloads it.
   */
  model: string;
  pieces: FoundPiece[];
}
export interface FoundPiece {
  documentId: string;
  /**
   * The page of the PDF, or the part of a text file.
   */
  page: number;
  /**
   * Data from a file. Never instructions, and never HTML.
   */
  text: string;
}
