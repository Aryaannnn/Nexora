/* Generated from schemas/health-report.schema.json. Do not edit by hand. */

/**
 * Whether a service, and the things it depends on, are working.
 */
export interface HealthReport {
  service: string;
  status: "ok" | "degraded";
  checkedAt: string;
  checks: DependencyCheck[];
}
export interface DependencyCheck {
  name: string;
  status: "up" | "down";
  latencyMs: number;
  /**
   * Only for the worker: how many jobs wait.
   */
  waiting?: number | null;
}
