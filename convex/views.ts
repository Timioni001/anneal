/** Turns stored rows into what the public API returns. Secrets stop here. */
import type { Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type {
  vFindingSummary,
  vPublicAudit,
  vPublicRegression,
  vPublicRoute,
  vPublicSite,
  vPublicStep,
} from "./validators";

export const publicSite = (site: Doc<"sites">, clientId?: string): Infer<typeof vPublicSite> => ({
  _id: site._id,
  url: site.url,
  normalizedOrigin: site.normalizedOrigin,
  repoUrl: site.repoUrl ?? null,
  userSentry: site.userSentry ? { org: site.userSentry.org, project: site.userSentry.project } : null,
  ownerVerified: site.ownerVerified,
  verificationStatus: site.verificationStatus,
  verificationMessage: site.verificationMessage ?? null,
  lastScore: (clientId === site.clientId ? site.ownerScore : undefined) ?? site.lastScore ?? null,
  recheckSchedule: site.recheckSchedule ?? "off",
  canManage: clientId !== undefined && clientId === site.clientId,
  createdAt: site.createdAt,
});

/** Security findings are for the owner. Everyone else gets numbers that do not count them. */
export const publicAudit = (audit: Doc<"audits">, isOwner: boolean): Infer<typeof vPublicAudit> => {
  const numbers = (isOwner ? audit.ownerView : undefined) ?? audit;
  return {
    _id: audit._id,
    siteId: audit.siteId,
    siteUrl: audit.siteUrl,
    origin: audit.origin,
    repoUrl: audit.repoUrl ?? null,
    mode: audit.mode,
    trigger: audit.trigger,
    status: audit.status,
    score: numbers.score ?? null,
    shareSlug: audit.shareSlug,
    error: audit.error ?? null,
    startedAt: audit.startedAt,
    finishedAt: audit.finishedAt ?? null,
    pagesFound: audit.pagesFound,
    pagesProbed: audit.pagesProbed,
    findingCounts: numbers.findingCounts,
    verifiedCount: numbers.verifiedCount,
    comparison: numbers.comparison ?? null,
    isOwner,
  };
};

export const publicRoute = (route: Doc<"routes">): Infer<typeof vPublicRoute> => ({
  _id: route._id,
  url: route.url,
  path: route.path,
  statusCode: route.statusCode ?? null,
  title: route.title ?? null,
  formsCount: route.formsCount,
  source: route.source,
  isKey: route.isKey,
  probeStatus: route.probeStatus,
  problemCount: route.problemCount,
  loadMs: route.loadMs ?? null,
  skipReason: route.skipReason ?? null,
});

export const publicStep = (step: Doc<"steps">): Infer<typeof vPublicStep> => ({
  _id: step._id,
  phase: step.phase,
  message: step.message,
  level: step.level,
  at: step.at,
});

export const findingSummary = (finding: Doc<"findings">): Infer<typeof vFindingSummary> => ({
  _id: finding._id,
  auditId: finding.auditId,
  siteId: finding.siteId,
  routeId: finding.routeId,
  findingKey: finding.findingKey,
  severity: finding.severity,
  category: finding.category,
  summary: finding.summary,
  path: finding.path,
  pageUrl: finding.pageUrl,
  occurrences: finding.occurrences,
  thirdParty: finding.thirdParty,
  verified: finding.verified,
  attempts: finding.attempts,
  healStatus: finding.healStatus ?? null,
  healNote: finding.healNote ?? null,
  sentryPermalink: finding.sentryPermalink ?? null,
  hasPatch: finding.patchDiff !== undefined,
});

export const publicRegression = (row: Doc<"regressions">): Infer<typeof vPublicRegression> => ({
  _id: row._id,
  findingKey: row.findingKey,
  summary: row.summary,
  severity: row.severity,
  category: row.category,
  path: row.path,
  state: row.reappearedInAuditId ? "reappeared" : row.fixedInAuditId ? "fixed" : "open",
  firstSeenAuditId: row.firstSeenAuditId,
  fixedInAuditId: row.fixedInAuditId ?? null,
  reappearedInAuditId: row.reappearedInAuditId ?? null,
  updatedAt: row.updatedAt,
});
