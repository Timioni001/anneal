import type { ControlTarget } from "./press";

/** Shared vocabulary for the backend, the probe and the UI. One place, no duplicates. */

export const AUDIT_MODES = ["watch", "heal"] as const;
export type AuditMode = (typeof AUDIT_MODES)[number];

export const AUDIT_STATUSES = ["queued", "mapping", "probing", "grouping", "healing", "done", "failed"] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const CATEGORIES = [
  "crash",
  "network",
  "broken_link",
  "broken_asset",
  "slow",
  "mixed_content",
  "api_error",
  "dead_button",
  "security",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const HEAL_STATUSES = ["pending", "reproduced", "not_reproduced", "patched", "verified", "failed"] as const;
export type HealStatus = (typeof HEAL_STATUSES)[number];

export const STEP_LEVELS = ["info", "warn", "error"] as const;
export type StepLevel = (typeof STEP_LEVELS)[number];

export const PROBE_STATUSES = ["pending", "ok", "problem", "skipped"] as const;
export type ProbeStatus = (typeof PROBE_STATUSES)[number];

/** Hard limits. The safety section of ARCHITECTURE.md explains each one. */
export const LIMITS = {
  maxPages: 40,
  /** Same-origin links that were not mapped are checked with a single GET each. */
  maxLinkChecks: 20,
  /** Buttons pressed on one page, and in one audit. */
  maxControlsPerPage: 40,
  maxControls: 120,
  minNavigationIntervalMs: 1000,
  probePhaseMs: 10 * 60_000,
  healPhaseMs: 20 * 60_000,
  /** Pressing the buttons of Heal's copy of the repo. */
  pressCopyMs: 5 * 60_000,
  maxCopyPages: 15,
  maxHealFindings: 5,
  maxPatchAttempts: 3,
  maxFindings: 100,
  llmTokensPerAudit: 120_000,
  /** Everyone together. The site is public and one account pays for the patches. */
  llmTokensPerDay: 300_000,
  slowPageMs: 6000,
  maxErrorsPerPage: 25,
  /** Answers asked for again to see whether other sites may read them. */
  maxCorsChecks: 5,
} as const;

/** What the browser saw go wrong, before Sentry groups it. */
export type RawErrorKind =
  | "uncaught"
  | "console"
  | "request_failed"
  | "http_error"
  | "document_error"
  | "broken_link"
  | "broken_asset"
  | "mixed_content"
  | "slow"
  | "dead_control"
  | SecurityKind;

export type SecurityKind =
  "leaked_secret" | "exposed_file" | "exposed_data" | "readable_cookie" | "open_cors" | "open_admin";

interface HttpExchange {
  method: string;
  url: string;
  status?: number;
  resourceType?: string;
  failure?: string;
}

export interface SecurityDetail {
  /** Finds this kind of secret again. */
  pattern?: string;
  serviceRole?: boolean;
  /** Field names that make an answer private. */
  fields?: string[];
  credentials?: boolean;
  cookie?: string;
}

export interface RawError {
  kind: RawErrorKind;
  category: Category;
  /** URL of the page being probed when this happened. */
  pageUrl: string;
  /** Where the problem lives: the page, or the address of the broken link, file or endpoint. */
  path: string;
  message: string;
  stack?: string;
  exchange?: HttpExchange;
  /** The control that was pressed when this happened. */
  control?: ControlTarget;
  /** What the repro test needs to recognise a security problem. Never the secret itself. */
  security?: SecurityDetail;
  /** Seen in the sandbox copy of the repo, not on the live site. */
  onCopy?: boolean;
  /** Storage id of a picture taken at that moment. */
  screenshotId?: string;
  thirdParty: boolean;
}

export interface PageResult {
  url: string;
  finalUrl: string;
  path: string;
  status?: number;
  title?: string;
  loadMs?: number;
  outcome: "ok" | "problem" | "skipped";
  skipReason?: string;
  /** State-changing requests the page tried to send. Watch mode stops them. */
  blockedWrites: number;
  consoleLines: string[];
  errors: RawError[];
  screenshot?: string;
}
