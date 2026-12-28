/* Generated from schemas/answer-plan.schema.json. Do not edit by hand. */

/**
 * What the browser sends when the person presses a button under a plan. The model has no way to send this.
 */
export interface AnswerPlan {
  choice: "add" | "decline";
  /**
   * Goes up with every edit. A request about an older version is refused.
   */
  version: number;
  /**
   * The browser's time zone, such as "Europe/Paris".
   */
  timeZone: string;
}
