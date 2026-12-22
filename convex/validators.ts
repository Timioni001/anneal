import { v } from "convex/values";
import { CONTROL_OUTCOMES } from "../shared/press";
import {
  AUDIT_MODES,
  AUDIT_STATUSES,
  CATEGORIES,
  HEAL_STATUSES,
  PROBE_STATUSES,
  SEVERITIES,
  STEP_LEVELS,
} from "../shared/types";

const oneOf = <const T extends readonly string[]>(values: T) =>
  v.union(...values.map((value) => v.literal(value as T[number])));

export const vMode = oneOf(AUDIT_MODES);
export const vStatus = oneOf(AUDIT_STATUSES);
export const vSeverity = oneOf(SEVERITIES);
export const vCategory = oneOf(CATEGORIES);
export const vHealStatus = oneOf(HEAL_STATUSES);
export const vLevel = oneOf(STEP_LEVELS);
export const vProbeStatus = oneOf(PROBE_STATUSES);
export const vOutcome = oneOf(CONTROL_OUTCOMES);
export const vRecheck = v.union(v.literal("off"), v.literal("daily"));
export const vVerification = v.union(
  v.literal("unverified"),
  v.literal("checking"),
  v.literal("verified"),
  v.literal("failed"),
);
export const vRouteSource = v.union(v.literal("firecrawl"), v.literal("sentry"));

const vExchange = {
  method: v.string(),
  url: v.string(),
};
export const vEvidence = v.object({
  steps: v.array(v.string()),
  consoleLines: v.array(v.string()),
  request: v.optional(v.object({ ...vExchange, resourceType: v.optional(v.string()) })),
  response: v.optional(v.object({ status: v.optional(v.number()), failure: v.optional(v.string()) })),
});

export const vSeverityCounts = v.object({
  critical: v.number(),
  high: v.number(),
  medium: v.number(),
  low: v.number(),
});
export const vComparison = v.object({
  previousAuditId: v.optional(v.id("audits")),
  added: v.number(),
  fixed: v.number(),
  reappeared: v.number(),
  persisting: v.number(),
  unchecked: v.number(),
});

/** What a visitor may see of a site. Tokens and the owner's client id never appear here. */
export const vPublicSite = v.object({
  _id: v.id("sites"),
  url: v.string(),
  normalizedOrigin: v.string(),
  repoUrl: v.union(v.string(), v.null()),
  userSentry: v.union(v.object({ org: v.string(), project: v.string() }), v.null()),
  ownerVerified: v.boolean(),
  verificationStatus: vVerification,
  verificationMessage: v.union(v.string(), v.null()),
  lastScore: v.union(v.number(), v.null()),
  recheckSchedule: vRecheck,
  canManage: v.boolean(),
  createdAt: v.number(),
});

export const vPublicAudit = v.object({
  _id: v.id("audits"),
  siteId: v.id("sites"),
  siteUrl: v.string(),
  origin: v.string(),
  repoUrl: v.union(v.string(), v.null()),
  mode: vMode,
  trigger: v.union(v.literal("manual"), v.literal("scheduled")),
  status: vStatus,
  score: v.union(v.number(), v.null()),
  shareSlug: v.string(),
  error: v.union(v.string(), v.null()),
  startedAt: v.number(),
  finishedAt: v.union(v.number(), v.null()),
  pagesFound: v.number(),
  pagesProbed: v.number(),
  findingCounts: vSeverityCounts,
  verifiedCount: v.number(),
  comparison: v.union(vComparison, v.null()),
  /** The caller added this site, so the security findings are included. */
  isOwner: v.boolean(),
});

export const vPublicRoute = v.object({
  _id: v.id("routes"),
  url: v.string(),
  path: v.string(),
  statusCode: v.union(v.number(), v.null()),
  title: v.union(v.string(), v.null()),
  formsCount: v.number(),
  source: vRouteSource,
  isKey: v.boolean(),
  probeStatus: vProbeStatus,
  problemCount: v.number(),
  loadMs: v.union(v.number(), v.null()),
  skipReason: v.union(v.string(), v.null()),
});

export const vPublicControl = v.object({
  _id: v.id("controls"),
  routeId: v.id("routes"),
  label: v.string(),
  outcome: vOutcome,
  note: v.union(v.string(), v.null()),
});

export const vPublicStep = v.object({
  _id: v.id("steps"),
  phase: vStatus,
  message: v.string(),
  level: vLevel,
  at: v.number(),
});

const findingSummary = {
  _id: v.id("findings"),
  auditId: v.id("audits"),
  siteId: v.id("sites"),
  routeId: v.id("routes"),
  findingKey: v.string(),
  severity: vSeverity,
  category: vCategory,
  summary: v.string(),
  path: v.string(),
  pageUrl: v.string(),
  occurrences: v.number(),
  thirdParty: v.boolean(),
  verified: v.boolean(),
  attempts: v.number(),
  healStatus: v.union(vHealStatus, v.null()),
  healNote: v.union(v.string(), v.null()),
  sentryPermalink: v.union(v.string(), v.null()),
  hasPatch: v.boolean(),
};
export const vFindingSummary = v.object(findingSummary);
export const vFindingDetail = v.object({
  ...findingSummary,
  evidence: vEvidence,
  screenshotUrl: v.union(v.string(), v.null()),
  reproTest: v.string(),
  sentryIssueId: v.union(v.string(), v.null()),
  stackTrace: v.union(v.string(), v.null()),
  stackSource: v.union(v.literal("probe"), v.literal("sentry"), v.null()),
  patchDiff: v.union(v.string(), v.null()),
  patchExplanation: v.union(v.string(), v.null()),
  regressionTest: v.union(v.string(), v.null()),
});

export const vPublicRegression = v.object({
  _id: v.id("regressions"),
  findingKey: v.string(),
  summary: v.string(),
  severity: vSeverity,
  category: vCategory,
  path: v.string(),
  state: v.union(v.literal("open"), v.literal("fixed"), v.literal("reappeared")),
  firstSeenAuditId: v.id("audits"),
  fixedInAuditId: v.union(v.id("audits"), v.null()),
  reappearedInAuditId: v.union(v.id("audits"), v.null()),
  updatedAt: v.number(),
});
