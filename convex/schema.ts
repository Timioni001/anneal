import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  vCapsuleCategory,
  vSealedCapsule,
  vCategory,
  vComparison,
  vEvidence,
  vGuards,
  vHealStatus,
  vLevel,
  vMode,
  vOperator,
  vOutcome,
  vPlace,
  vProbeStatus,
  vProof,
  vRecheck,
  vRepo,
  vRouteSource,
  vRunStatus,
  vSeverity,
  vSeverityCounts,
  vSpeed,
  vStatus,
  vTests,
  vVerification,
  vVersionStatus,
} from "./validators";

export default defineSchema({
  sites: defineTable({
    url: v.string(),
    normalizedOrigin: v.string(),
    repoUrl: v.optional(v.string()),
    userSentry: v.optional(v.object({ org: v.string(), project: v.string(), tokenRef: v.id("credentials") })),
    ownerVerified: v.boolean(),
    verificationToken: v.string(),
    verificationStatus: vVerification,
    verificationMessage: v.optional(v.string()),
    lastScore: v.optional(v.number()),
    /** The score with the security findings in it. Only the owner gets this one. */
    ownerScore: v.optional(v.number()),
    recheckSchedule: v.optional(vRecheck),
    /** Anonymous id of the browser that added the site. It works like a password, so no query returns it. */
    clientId: v.string(),
    createdAt: v.number(),
  })
    .index("by_client_origin", ["clientId", "normalizedOrigin"])
    .index("by_recheck", ["recheckSchedule"]),

  /** Sentry tokens users link. Only internal functions read this table. */
  credentials: defineTable({ siteId: v.id("sites"), token: v.string() }).index("by_site", ["siteId"]),

  audits: defineTable({
    siteId: v.id("sites"),
    siteUrl: v.string(),
    /** Where the site ended up after redirects. Everything is measured against this. */
    origin: v.string(),
    repoUrl: v.optional(v.string()),
    mode: vMode,
    trigger: v.union(v.literal("manual"), v.literal("scheduled")),
    status: vStatus,
    score: v.optional(v.number()),
    shareSlug: v.string(),
    error: v.optional(v.string()),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    workflowId: v.optional(v.string()),
    pagesFound: v.number(),
    pagesProbed: v.number(),
    findingCounts: vSeverityCounts,
    verifiedCount: v.number(),
    comparison: v.optional(vComparison),
    /** The security check asked everything, so a missing problem here is a fixed problem. */
    secured: v.optional(v.boolean()),
    /** The same numbers with the security findings in them. Set only when there are any. */
    ownerView: v.optional(
      v.object({
        findingCounts: vSeverityCounts,
        verifiedCount: v.number(),
        score: v.optional(v.number()),
        comparison: v.optional(vComparison),
      }),
    ),
    /** Raw probe output, kept between phases and deleted when the audit ends. */
    rawStorageId: v.optional(v.id("_storage")),
    robotsTxt: v.optional(v.string()),
    llmTokensUsed: v.number(),
    /** A spoken security briefing (ElevenLabs), generated on request. */
    voice: v.optional(v.object({ storageId: v.id("_storage"), script: v.string(), createdAt: v.number() })),
    /** An independent scan of the target by Cloudflare URL Scanner. */
    scan: v.optional(v.object({ uuid: v.string(), resultUrl: v.string(), submittedAt: v.number() })),
    heal: v.optional(
      v.object({
        sandboxId: v.string(),
        baseUrl: v.string(),
        start: v.string(),
        test: v.union(v.string(), v.null()),
        baseline: v.union(v.literal("pass"), v.literal("fail"), v.literal("none")),
        deadline: v.number(),
      }),
    ),
  })
    .index("by_slug", ["shareSlug"])
    .index("by_site", ["siteId", "startedAt"])
    .index("by_site_status", ["siteId", "status", "startedAt"]),

  routes: defineTable({
    auditId: v.id("audits"),
    url: v.string(),
    path: v.string(),
    statusCode: v.optional(v.number()),
    title: v.optional(v.string()),
    formsCount: v.number(),
    source: vRouteSource,
    rank: v.number(),
    isKey: v.boolean(),
    probeStatus: vProbeStatus,
    problemCount: v.number(),
    /** Every control on the page got an answer, so a missing bug here is a fixed bug. */
    pressed: v.optional(v.boolean()),
    loadMs: v.optional(v.number()),
    skipReason: v.optional(v.string()),
    screenshotStorageId: v.optional(v.id("_storage")),
    /** The user's own production issue on this page, when one led us here. */
    userIssue: v.optional(v.object({ id: v.string(), title: v.string(), stackTrace: v.optional(v.string()) })),
  })
    .index("by_audit", ["auditId", "rank"])
    .index("by_audit_url", ["auditId", "url"]),

  /** Buttons and other controls, with what happened when each was pressed. */
  controls: defineTable({
    auditId: v.id("audits"),
    routeId: v.id("routes"),
    label: v.string(),
    outcome: vOutcome,
    note: v.optional(v.string()),
  }).index("by_audit", ["auditId"]),

  steps: defineTable({
    auditId: v.id("audits"),
    phase: vStatus,
    message: v.string(),
    level: vLevel,
    at: v.number(),
  }).index("by_audit", ["auditId", "at"]),

  findings: defineTable({
    auditId: v.id("audits"),
    siteId: v.id("sites"),
    routeId: v.id("routes"),
    findingKey: v.string(),
    severity: vSeverity,
    severityRank: v.number(),
    category: vCategory,
    summary: v.string(),
    message: v.string(),
    path: v.string(),
    pageUrl: v.string(),
    occurrences: v.number(),
    thirdParty: v.boolean(),
    evidence: vEvidence,
    /** The control to press, when the bug needs one. */
    control: v.optional(v.string()),
    screenshotStorageId: v.optional(v.id("_storage")),
    reproTest: v.string(),
    sentryIssueId: v.optional(v.string()),
    sentryPermalink: v.optional(v.string()),
    stackTrace: v.optional(v.string()),
    stackSource: v.optional(v.union(v.literal("probe"), v.literal("sentry"))),
    patchDiff: v.optional(v.string()),
    patchStorageId: v.optional(v.id("_storage")),
    patchExplanation: v.optional(v.string()),
    regressionTest: v.optional(v.string()),
    verified: v.boolean(),
    attempts: v.number(),
    healStatus: v.optional(vHealStatus),
    healNote: v.optional(v.string()),
  }).index("by_audit", ["auditId", "severityRank"]),

  regressions: defineTable({
    siteId: v.id("sites"),
    findingKey: v.string(),
    summary: v.string(),
    severity: vSeverity,
    category: vCategory,
    path: v.string(),
    /** Page the bug was last seen on. Only an audit that opens it can call the bug fixed. */
    pageUrl: v.string(),
    /** The bug shows only when a control is pressed. */
    needsPress: v.optional(v.boolean()),
    firstSeenAuditId: v.id("audits"),
    fixedInAuditId: v.optional(v.id("audits")),
    reappearedInAuditId: v.optional(v.id("audits")),
    updatedAt: v.number(),
  })
    .index("by_site", ["siteId", "updatedAt"])
    .index("by_site_key", ["siteId", "findingKey"]),

  /** One evolution of one app. */
  runs: defineTable({
    clientId: v.string(),
    name: v.string(),
    /** Missing for the example shop, which is made on the machine. */
    repo: v.optional(vRepo),
    status: vRunStatus,
    shareSlug: v.string(),
    error: v.optional(v.string()),
    startedAt: v.number(),
    /** When its turn came. */
    beganAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    workflowId: v.optional(v.string()),
    commit: v.optional(v.string()),
    generation: v.number(),
    generations: v.number(),
    temperature: v.number(),
    /** Whether a model could write code for this run. */
    rewrites: v.boolean(),
    llmTokensUsed: v.number(),
    base: v.optional(vSpeed),
    guards: v.optional(vGuards),
    tests: v.optional(vTests),
    bestId: v.optional(v.id("versions")),
    bestEnergy: v.number(),
    /** The machine of the final race, and what each turn on it measured. */
    arena: v.optional(v.object({ sandboxId: v.string(), place: vPlace })),
    turns: v.optional(v.array(v.id("_storage"))),
    proof: v.optional(vProof),
    filmBeforeId: v.optional(v.id("_storage")),
    filmAfterId: v.optional(v.id("_storage")),
  })
    .index("by_slug", ["shareSlug"])
    .index("by_client", ["clientId", "startedAt"])
    .index("by_status", ["status", "startedAt"]),

  /** The machines of a run. Each one holds a version and tries changes on it. */
  machines: defineTable({
    runId: v.id("runs"),
    machine: v.number(),
    sandboxId: v.string(),
    place: vPlace,
    commit: v.string(),
    tests: vTests,
    /** Set once the original was measured here. */
    measured: v.optional(
      v.object({ speed: vSpeed, noise: v.number(), reportId: v.id("_storage"), currentId: v.id("versions") }),
    ),
  }).index("by_run", ["runId", "machine"]),

  versions: defineTable({
    runId: v.id("runs"),
    machine: v.number(),
    generation: v.number(),
    temperature: v.number(),
    parentId: v.optional(v.id("versions")),
    partnerId: v.optional(v.id("versions")),
    operator: v.optional(vOperator),
    title: v.string(),
    explanation: v.optional(v.string()),
    status: vVersionStatus,
    speed: v.optional(vSpeed),
    energy: v.optional(v.number()),
    /** Why it was kept or not. */
    reason: v.optional(v.string()),
    /** Everything that differs from the original, images included, and the part a person can read. */
    patchId: v.optional(v.id("_storage")),
    diffId: v.optional(v.id("_storage")),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
  }).index("by_run", ["runId", "generation", "machine"]),

  runSteps: defineTable({ runId: v.id("runs"), message: v.string(), level: vLevel, at: v.number() }).index("by_run", [
    "runId",
    "at",
  ]),

  /** Anneal's one post-quantum signing key. Only internal functions read the secret half. */
  sealKeys: defineTable({
    publicKey: v.string(),
    secretKey: v.string(),
    alg: v.string(),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),

  /** A sealed Proof Capsule for one confirmed break-in. The sealed JSON lives in storage. */
  capsules: defineTable({
    auditId: v.id("audits"),
    findingId: v.optional(v.id("findings")),
    category: vCapsuleCategory,
    summary: v.string(),
    /** sha3-256 of the capsule's canonical bytes, hex. Doubles as the public id to look it up by. */
    digest: v.string(),
    /** The whole sealed capsule, small enough to keep inline so any query can return it. */
    sealed: vSealedCapsule,
    createdAt: v.number(),
  })
    .index("by_audit", ["auditId"])
    .index("by_digest", ["digest"]),

  /** Every sandbox we start, so a crash can never leave one running. */
  sandboxes: defineTable({
    auditId: v.optional(v.id("audits")),
    runId: v.optional(v.id("runs")),
    sandboxId: v.string(),
    deleted: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_audit", ["auditId", "deleted"])
    .index("by_run", ["runId", "deleted"])
    .index("by_sandbox", ["sandboxId"])
    .index("by_deleted", ["deleted", "createdAt"]),
});
