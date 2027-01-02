/* Generated from schemas/answer-reminder.schema.json. Do not edit by hand. */

/**
 * A press on a button of a reminder.
 */
export interface AnswerReminder {
  /**
   * "later" means 10 minutes later.
   */
  action: "done" | "later" | "tomorrow";
}
