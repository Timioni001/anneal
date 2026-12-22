import type { Severity } from "./types";

export const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 25,
  high: 12,
  medium: 5,
  low: 2,
};

/** Starts at 100, subtracts by severity, never goes below 0. */
export function healthScore(severities: readonly Severity[]): number {
  const lost = severities.reduce((sum, severity) => sum + SEVERITY_WEIGHT[severity], 0);
  return Math.max(0, 100 - lost);
}
