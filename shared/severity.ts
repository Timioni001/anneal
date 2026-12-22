import type { RawErrorKind, Severity } from "./types";

export interface SeverityInput {
  kind: RawErrorKind;
  status?: number;
  /** A placeholder link matters less than a button. */
  isLink?: boolean;
  /** Passwords or other credentials, not only personal details. */
  credentials?: boolean;
  isKeyPage: boolean;
  thirdParty: boolean;
}

/**
 * Uncaught exception on a key page: critical. 5xx or API error: high.
 * Broken link or asset: medium. Slow page or mixed content: low.
 */
export function severityFor(input: SeverityInput): Severity {
  // Someone else's script or endpoint failing is worth knowing, not worth waking up for.
  if (input.thirdParty && input.kind !== "uncaught") return "low";
  switch (input.kind) {
    case "uncaught":
      return input.isKeyPage ? "critical" : "high";
    case "http_error":
      return "high";
    case "document_error":
    case "broken_link":
      return (input.status ?? 0) >= 500 ? "high" : "medium";
    case "broken_asset":
      return (input.status ?? 0) >= 500 ? "high" : "medium";
    case "dead_control":
      if (input.isLink) return "low";
      return input.isKeyPage ? "high" : "medium";
    case "leaked_secret":
    case "exposed_file":
      return "critical";
    case "exposed_data":
      return input.credentials ? "critical" : "high";
    case "open_admin":
    case "open_cors":
      return "high";
    case "readable_cookie":
      return "medium";
    case "request_failed":
    case "console":
      return "medium";
    case "mixed_content":
    case "slow":
      return "low";
  }
}

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const severityRank = (severity: Severity): number => RANK[severity];

export function worstSeverity(severities: readonly Severity[]): Severity {
  return severities.reduce<Severity>((worst, s) => (RANK[s] < RANK[worst] ? s : worst), "low");
}
