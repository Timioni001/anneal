import { start } from "@convex-dev/workflow";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { LIMITS } from "../shared/types";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { isOwner, randomToken, requireOwnSite, userError } from "./access";
import { enforceLimit } from "./limits";
import {
  vFindingDetail,
  vFindingSummary,
  vMode,
  vPublicAudit,
  vPublicControl,
  vPublicRegression,
  vPublicRoute,
  vPublicStep,
} from "./validators";
import { findingSummary, publicAudit, publicRegression, publicRoute, publicStep } from "./views";

async function latestAudit(ctx: MutationCtx, siteId: Id<"sites">): Promise<Doc<"audits"> | null> {
  return await ctx.db
    .query("audits")
    .withIndex("by_site", (q) => q.eq("siteId", siteId))
    .order("desc")
    .first();
}

const isRunning = (audit: Doc<"audits"> | null): audit is Doc<"audits"> =>
  audit !== null && audit.status !== "done" && audit.status !== "failed";

async function queueAudit(
  ctx: MutationCtx,
  site: Doc<"sites">,
  mode: "watch" | "heal",
  trigger: "manual" | "scheduled",
): Promise<{ auditId: Id<"audits">; shareSlug: string }> {
  const shareSlug = randomToken();
  const now = Date.now();
  const auditId = await ctx.db.insert("audits", {
    siteId: site._id,
    siteUrl: site.url,
    origin: site.normalizedOrigin,
    ...(site.repoUrl ? { repoUrl: site.repoUrl } : {}),
    mode,
    trigger,
    status: "queued",
    shareSlug,
    startedAt: now,
    pagesFound: 0,
    pagesProbed: 0,
    findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
    verifiedCount: 0,
    llmTokensUsed: 0,
  });
  await ctx.db.insert("steps", {
    auditId,
    phase: "queued",
    message: `Queued a ${mode === "heal" ? "Heal" : "Watch"} audit of ${new URL(site.url).host}`,
    level: "info",
    at: now,
  });
  const workflowId = await start(
    ctx,
    internal.pipeline.runAudit,
    { auditId, heal: mode === "heal" },
    { onComplete: internal.pipeline.onComplete, context: { auditId } },
  );
  await ctx.db.patch("audits", auditId, { workflowId });
  return { auditId, shareSlug };
}

/** Starts an audit. If one is already running for the site, returns that one. */
export const startAudit = mutation({
  args: { siteId: v.id("sites"), mode: vMode, clientId: v.string() },
  returns: v.object({ auditId: v.id("audits"), shareSlug: v.string() }),
  handler: async (ctx, { siteId, mode, clientId }) => {
    const site = await requireOwnSite(ctx, siteId, clientId);
    if (mode === "heal" && !site.repoUrl) {
      throw userError("no_repo", "Heal mode needs the site's public GitHub repo. Add it, then start again.");
    }
    const latest = await latestAudit(ctx, siteId);
    if (isRunning(latest)) return { auditId: latest._id, shareSlug: latest.shareSlug };
    await enforceLimit(ctx, mode === "heal" ? "healPerClient" : "watchPerClient", clientId);
    if (mode === "heal") await enforceLimit(ctx, "healGlobal");
    await enforceLimit(ctx, "auditsGlobal");
    return await queueAudit(ctx, site, mode, "manual");
  },
});

/** Called by the daily cron. Works through the sites in pages and spaces the audits out. */
export const startRechecks = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("sites")
      .withIndex("by_recheck", (q) => q.eq("recheckSchedule", "daily"))
      .paginate({ cursor, numItems: 20 });
    for (const [index, site] of page.page.entries()) {
      await ctx.scheduler.runAfter(index * 30_000, internal.audits.recheckSite, { siteId: site._id });
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(page.page.length * 30_000, internal.audits.startRechecks, {
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});

export const recheckSite = internalMutation({
  args: { siteId: v.id("sites") },
  returns: v.null(),
  handler: async (ctx, { siteId }) => {
    const site = await ctx.db.get("sites", siteId);
    if (!site || site.recheckSchedule !== "daily") return null;
    if (isRunning(await latestAudit(ctx, siteId))) return null;
    await queueAudit(ctx, site, "watch", "scheduled");
    return null;
  },
});

/** By id or by share link. Anyone with the link can watch. */
export const getAudit = query({
  args: { auditId: v.optional(v.id("audits")), shareSlug: v.optional(v.string()), clientId: v.optional(v.string()) },
  returns: v.union(vPublicAudit, v.null()),
  handler: async (ctx, { auditId, shareSlug, clientId }) => {
    const audit = auditId
      ? await ctx.db.get("audits", auditId)
      : shareSlug
        ? await ctx.db
            .query("audits")
            .withIndex("by_slug", (q) => q.eq("shareSlug", shareSlug))
            .unique()
        : null;
    return audit ? publicAudit(audit, await isOwner(ctx, audit.siteId, clientId)) : null;
  },
});

export const listAudits = query({
  args: { siteId: v.id("sites"), limit: v.optional(v.number()), clientId: v.optional(v.string()) },
  returns: v.array(vPublicAudit),
  handler: async (ctx, { siteId, limit, clientId }) => {
    const audits = await ctx.db
      .query("audits")
      .withIndex("by_site", (q) => q.eq("siteId", siteId))
      .order("desc")
      .take(Math.max(1, Math.min(limit ?? 30, 100)));
    const owner = await isOwner(ctx, siteId, clientId);
    return audits.map((audit) => publicAudit(audit, owner));
  },
});

export const listSteps = query({
  args: {
    auditId: v.id("audits"),
    order: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(vPublicStep),
  handler: async (ctx, { auditId, order, paginationOpts }) => {
    const result = await ctx.db
      .query("steps")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .order(order ?? "asc")
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(publicStep) };
  },
});

export const listRoutes = query({
  args: { auditId: v.id("audits") },
  returns: v.array(vPublicRoute),
  handler: async (ctx, { auditId }) => {
    const routes = await ctx.db
      .query("routes")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxPages);
    return routes.map(publicRoute);
  },
});

/** Every button found, in the order it was pressed. */
export const listControls = query({
  args: { auditId: v.id("audits") },
  returns: v.array(vPublicControl),
  handler: async (ctx, { auditId }) => {
    const rows = await ctx.db
      .query("controls")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxControls);
    return rows.map(({ _id, routeId, label, outcome, note }) => ({ _id, routeId, label, outcome, note: note ?? null }));
  },
});

/** Worst first. Large fields such as traces and patches come from getFinding. */
export const listFindings = query({
  args: { auditId: v.id("audits"), clientId: v.optional(v.string()) },
  returns: v.array(vFindingSummary),
  handler: async (ctx, { auditId, clientId }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit) return [];
    const owner = await isOwner(ctx, audit.siteId, clientId);
    const findings = await ctx.db
      .query("findings")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxFindings);
    return findings.filter((finding) => owner || finding.category !== "security").map(findingSummary);
  },
});

export const getFinding = query({
  args: { findingId: v.id("findings"), clientId: v.optional(v.string()) },
  returns: v.union(vFindingDetail, v.null()),
  handler: async (ctx, { findingId, clientId }) => {
    const finding = await ctx.db.get("findings", findingId);
    if (!finding) return null;
    if (finding.category === "security" && !(await isOwner(ctx, finding.siteId, clientId))) return null;
    return {
      ...findingSummary(finding),
      evidence: finding.evidence,
      screenshotUrl: finding.screenshotStorageId ? await ctx.storage.getUrl(finding.screenshotStorageId) : null,
      reproTest: finding.reproTest,
      sentryIssueId: finding.sentryIssueId ?? null,
      stackTrace: finding.stackTrace ?? null,
      stackSource: finding.stackSource ?? null,
      patchDiff: finding.patchDiff ?? null,
      patchExplanation: finding.patchExplanation ?? null,
      regressionTest: finding.regressionTest ?? null,
    };
  },
});

export const getRegressions = query({
  args: { siteId: v.id("sites"), clientId: v.optional(v.string()) },
  returns: v.array(vPublicRegression),
  handler: async (ctx, { siteId, clientId }) => {
    const owner = await isOwner(ctx, siteId, clientId);
    const rows = await ctx.db
      .query("regressions")
      .withIndex("by_site", (q) => q.eq("siteId", siteId))
      .order("desc")
      .take(100);
    return rows.filter((row) => owner || row.category !== "security").map(publicRegression);
  },
});
