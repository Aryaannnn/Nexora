/* Generated from schemas/edit-plan.schema.json. Do not edit by hand. */

/**
 * What the browser sends when the person changes a plan. Steps that are missing are removed.
 */
export interface EditPlan {
  /**
   * Goes up with every edit. A request about an older version is refused.
   */
  version: number;
  /**
   * @minItems 1
   * @maxItems 10
   */
  steps: [PlanStep, ...PlanStep[]];
}
/**
 * One thing to do on one day. Its ID becomes the ID of the task.
 */
export interface PlanStep {
  id: string;
  title: string;
  /**
   * A day such as "2026-12-31".
   */
  due: string;
}
