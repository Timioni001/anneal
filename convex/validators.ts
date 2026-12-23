import { v } from "convex/values";
import { OPERATORS, RUN_STATUSES, VERSION_STATUSES } from "../shared/evolve";
import { CONTROL_OUTCOMES } from "../shared/press";
import { CAPSULE_CATEGORIES } from "../shared/proofCapsule";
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

export const vCapsuleCategory = oneOf(CAPSULE_CATEGORIES);
export const vReplayStep = v.object({
  act: v.string(),
  method: v.optional(v.string()),
  url: v.optional(v.string()),
  note: v.string(),
});
export const vProofCapsule = v.object({
  version: v.number(),
  category: vCapsuleCategory,
  target: v.object({ origin: v.string(), sandboxId: v.string(), finishedAt: v.number() }),
  finding: v.object({
    summary: v.string(),
    markerField: v.optional(v.string()),
    maskedMarker: v.optional(v.string()),
    place: v.optional(v.string()),
  }),
  replay: v.array(vReplayStep),
  nonce: v.string(),
  issuedAt: v.number(),
});
/** A full sealed capsule as it moves between the backend and the verify page. */
export const vSealedCapsule = v.object({
  capsule: vProofCapsule,
  alg: v.string(),
  digest: v.string(),
  signature: v.string(),
  publicKey: v.string(),
});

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

export const vRunStatus = oneOf(RUN_STATUSES);
export const vVersionStatus = oneOf(VERSION_STATUSES);
export const vOperator = oneOf(OPERATORS);
export const vTests = v.union(v.literal("pass"), v.literal("fail"), v.literal("none"));
export const vRepo = v.object({ url: v.string(), branch: v.optional(v.string()), folder: v.optional(v.string()) });
export const vSpeed = v.object({ fcp: v.number(), lcp: v.number(), blocked: v.number(), bytes: v.number() });
/** How the app is built and served on a machine. */
export const vPlace = v.object({
  folder: v.string(),
  install: v.union(v.string(), v.null()),
  build: v.union(v.string(), v.null()),
  serve: v.string(),
  test: v.union(v.string(), v.null()),
});
/** How much of the original a new version is held against. */
export const vGuards = v.object({ pages: v.number(), texts: v.number(), links: v.number(), buttons: v.number() });
export const vProof = v.object({
  before: vSpeed,
  after: vSpeed,
  pages: v.array(v.object({ path: v.string(), before: vSpeed, after: vSpeed })),
  energy: v.number(),
  won: v.number(),
  of: v.number(),
  loads: v.number(),
  /** Why the winner failed the last check, or null. */
  problem: v.union(v.string(), v.null()),
  tests: vTests,
  patchSha256: v.string(),
  patchBytes: v.number(),
});

const orNull = <const T extends Parameters<typeof v.union>[0]>(value: T) => v.union(value, v.null());

export const vPublicRun = v.object({
  _id: v.id("runs"),
  name: v.string(),
  repoUrl: orNull(v.string()),
  status: vRunStatus,
  shareSlug: v.string(),
  error: orNull(v.string()),
  startedAt: v.number(),
  finishedAt: orNull(v.number()),
  commit: orNull(v.string()),
  generation: v.number(),
  generations: v.number(),
  temperature: v.number(),
  rewrites: v.boolean(),
  base: orNull(vSpeed),
  guards: orNull(vGuards),
  tests: orNull(vTests),
  bestId: orNull(v.id("versions")),
  bestEnergy: v.number(),
  bestSpeed: orNull(vSpeed),
  proof: orNull(vProof),
  patchUrl: orNull(v.string()),
  filmBeforeUrl: orNull(v.string()),
  filmAfterUrl: orNull(v.string()),
});
export const vPublicVersion = v.object({
  _id: v.id("versions"),
  machine: v.number(),
  generation: v.number(),
  temperature: v.number(),
  parentId: orNull(v.id("versions")),
  partnerId: orNull(v.id("versions")),
  operator: orNull(vOperator),
  title: v.string(),
  explanation: orNull(v.string()),
  status: vVersionStatus,
  speed: orNull(vSpeed),
  energy: orNull(v.number()),
  reason: orNull(v.string()),
  diffUrl: orNull(v.string()),
  startedAt: v.number(),
  finishedAt: orNull(v.number()),
});
export const vPublicRunStep = v.object({ _id: v.id("runSteps"), message: v.string(), level: vLevel, at: v.number() });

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
