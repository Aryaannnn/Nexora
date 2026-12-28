/* Generated from schemas/message.schema.json. Do not edit by hand. */

/**
 * One message in a chat, from the person or from the assistant.
 */
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /**
   * True if the answer reached its length limit before it was finished.
   */
  isCutOff: boolean;
  /**
   * True if the person stopped the answer before it was finished.
   */
  isStopped: boolean;
  /**
   * The tools that were used for this answer, in order.
   */
  tools: ToolUse[];
}
/**
 * A tool that Nexora used while answering. The chat shows it as a small card.
 */
export interface ToolUse {
  /**
   * Counts the tools in one answer. The same ID again means a new status.
   */
  id: number;
  name: "calculate" | "current_time" | "weather";
  /**
   * What the tool was given, for people to read. Empty if it needs nothing.
   */
  input: string;
  status: "running" | "done" | "failed";
}
