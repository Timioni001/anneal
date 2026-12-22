import { WorkflowManager, vWorkflowId } from "@convex-dev/workflow";
import { vResultValidator } from "@convex-dev/workpool";
import { v } from "convex/values";
import { diffRegressions } from "../shared/regressions";
import { healthScore } from "../shared/score";
import { LIMITS, type Severity } from "../shared/types";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { patchTokensLeft, spendPatchTokens } from "./limits";
import {
  vCategory,
  vEvidence,
  vHealStatus,
  vLevel,
  vOutcome,
  vProbeStatus,
  vRouteSource,
  vSeverity,
  vStatus,
} from "./validators";

const workflow = new WorkflowManager(components.workflow);

/** One durable workflow per audit. Each step is safe to lose: onComplete always cleans up. */
export const runAudit = workflow
  .define({ args: { auditId: v.id("audits"), heal: v.boolean() } })
  .handler(async (step, { auditId, heal }): Promise<void> => {
    await step.runAction(internal.node.mapping.run, { auditId });
    await step.runAction(internal.node.probing.run, { auditId });
    await step.runAction(internal.node.grouping.run, { auditId });
    if (heal) {
      const ready = await step.runAction(internal.node.healing.prepare, { auditId });
      if (ready) await step.runAction(internal.node.healing.pressCopy, { auditId });
      const findingIds = ready ? await step.runMutation(internal.pipeline.chooseFindings, { auditId }) : [];
      for (const findingId of findingIds) {
        await step.runAction(internal.node.healing.healFinding, { auditId, findingId });
      }
    }
    await step.runMutation(internal.pipeline.finish, { auditId });
  });

/** Runs exactly once for every audit, however it ends. */
export const onComplete = internalMutation({
  args: {
    workflowId: vWorkflowId,
    result: vResultValidator,
    context: v.object({ auditId: v.id("audits") }),
  },
  returns: v.null(),
  handler: async (ctx, { result, context: { auditId } }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (audit && audit.status !== "done" && audit.status !== "failed") {
      // The phase that failed has already explained itself. This covers the rest.
      await failAudit(
        ctx,
        audit,
        result.kind === "canceled"
          ? "The audit was cancelled."
          : "Something went wrong on our side. Start the audit again.",
      );
      if (result.kind === "failed") {
        await ctx.scheduler.runAfter(0, internal.node.cleanup.reportError, {
          message: result.error.slice(0, 2000),
          auditId,
        });
      }
    }
    if (audit?.rawStorageId) {
      await ctx.storage.delete(audit.rawStorageId);
      await ctx.db.patch("audits", auditId, { rawStorageId: undefined });
    }
    await ctx.scheduler.runAfter(0, internal.node.cleanup.deleteForAudit, { auditId });
    return null;
  },
});

async function logStep(
  ctx: MutationCtx,
  auditId: Id<"audits">,
  phase: Doc<"steps">["phase"],
  message: string,
  level: Doc<"steps">["level"] = "info",
): Promise<void> {
  await ctx.db.insert("steps", { auditId, phase, message: message.slice(0, 1000), level, at: Date.now() });
}

async function failAudit(ctx: MutationCtx, audit: Doc<"audits">, message: string): Promise<void> {
  await logStep(ctx, audit._id, audit.status, message, "error");
  await ctx.db.patch("audits", audit._id, { status: "failed", error: message, finishedAt: Date.now() });
}

export const fail = internalMutation({
  args: { auditId: v.id("audits"), message: v.string() },
  returns: v.null(),
  handler: async (ctx, { auditId, message }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (audit && audit.status !== "done" && audit.status !== "failed") await failAudit(ctx, audit, message);
    return null;
  },
});

export const log = internalMutation({
  args: { auditId: v.id("audits"), message: v.string(), level: v.optional(vLevel) },
  returns: v.null(),
  handler: async (ctx, { auditId, message, level }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (audit) await logStep(ctx, auditId, audit.status, message, level);
    return null;
  },
});

export const setStatus = internalMutation({
  args: { auditId: v.id("audits"), status: vStatus, message: v.string() },
  returns: v.null(),
  handler: async (ctx, { auditId, status, message }) => {
    await ctx.db.patch("audits", auditId, { status });
    await logStep(ctx, auditId, status, message);
    return null;
  },
});

export const load = internalQuery({
  args: { auditId: v.id("audits") },
  handler: async (ctx, { auditId }): Promise<{ audit: Doc<"audits">; site: Doc<"sites"> }> => {
    const audit = await ctx.db.get("audits", auditId);
    const site = audit ? await ctx.db.get("sites", audit.siteId) : null;
    if (!audit || !site) throw new Error("audit or site is gone");
    return { audit, site };
  },
});

export const loadSentryToken = internalQuery({
  args: { tokenRef: v.id("credentials") },
  handler: async (ctx, { tokenRef }): Promise<string | null> =>
    (await ctx.db.get("credentials", tokenRef))?.token ?? null,
});

export const loadRoutes = internalQuery({
  args: { auditId: v.id("audits") },
  handler: async (ctx, { auditId }): Promise<Doc<"routes">[]> =>
    await ctx.db
      .query("routes")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxPages),
});

export const loadFindings = internalQuery({
  args: { auditId: v.id("audits") },
  handler: async (ctx, { auditId }): Promise<Doc<"findings">[]> =>
    await ctx.db
      .query("findings")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxFindings),
});

export const loadFinding = internalQuery({
  args: { findingId: v.id("findings") },
  handler: async (ctx, { findingId }): Promise<Doc<"findings">> => {
    const finding = await ctx.db.get("findings", findingId);
    if (!finding) throw new Error("finding is gone");
    return finding;
  },
});

const vNewRoute = v.object({
  url: v.string(),
  path: v.string(),
  statusCode: v.optional(v.number()),
  title: v.optional(v.string()),
  formsCount: v.number(),
  source: vRouteSource,
  isKey: v.boolean(),
  userIssue: v.optional(v.object({ id: v.string(), title: v.string(), stackTrace: v.optional(v.string()) })),
});

export const saveMap = internalMutation({
  args: { auditId: v.id("audits"), origin: v.string(), robotsTxt: v.string(), routes: v.array(vNewRoute) },
  returns: v.null(),
  handler: async (ctx, { auditId, origin, robotsTxt, routes }) => {
    const kept = routes.slice(0, LIMITS.maxPages);
    for (const [rank, route] of kept.entries()) {
      await ctx.db.insert("routes", { ...route, auditId, rank, probeStatus: "pending", problemCount: 0 });
    }
    await ctx.db.patch("audits", auditId, { origin, robotsTxt, pagesFound: kept.length });
    return null;
  },
});

export const savePage = internalMutation({
  args: {
    auditId: v.id("audits"),
    url: v.string(),
    outcome: vProbeStatus,
    message: v.string(),
    level: vLevel,
    statusCode: v.optional(v.number()),
    title: v.optional(v.string()),
    loadMs: v.optional(v.number()),
    problemCount: v.number(),
    skipReason: v.optional(v.string()),
    screenshotStorageId: v.optional(v.id("_storage")),
  },
  returns: v.null(),
  handler: async (ctx, { auditId, url, outcome, message, level, statusCode, title, ...rest }) => {
    const route = await ctx.db
      .query("routes")
      .withIndex("by_audit_url", (q) => q.eq("auditId", auditId).eq("url", url))
      .first();
    const audit = await ctx.db.get("audits", auditId);
    if (!route || !audit) return null;
    await ctx.db.patch("routes", route._id, {
      ...rest,
      probeStatus: outcome,
      ...(statusCode !== undefined ? { statusCode } : {}),
      ...(title ? { title } : {}),
    });
    if (route.probeStatus === "pending") {
      await ctx.db.patch("audits", auditId, { pagesProbed: audit.pagesProbed + 1 });
    }
    await logStep(ctx, auditId, "probing", message, level);
    return null;
  },
});

export const saveControls = internalMutation({
  args: {
    auditId: v.id("audits"),
    controls: v.array(
      v.object({ pageUrl: v.string(), label: v.string(), outcome: vOutcome, note: v.optional(v.string()) }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { auditId, controls }) => {
    for (const { pageUrl, ...control } of controls) {
      const route = await ctx.db
        .query("routes")
        .withIndex("by_audit_url", (q) => q.eq("auditId", auditId).eq("url", pageUrl))
        .first();
      if (!route) continue;
      await ctx.db.insert("controls", { ...control, auditId, routeId: route._id });
      if (control.outcome === "dead" || control.outcome === "breaks") {
        await ctx.db.patch("routes", route._id, { probeStatus: "problem", problemCount: route.problemCount + 1 });
      }
    }
    return null;
  },
});

/** The copy's buttons get an answer, so the ones that were only listed make way for them. */
export const clearControls = internalMutation({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) => {
    const rows = await ctx.db
      .query("controls")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxControls);
    for (const row of rows) await ctx.db.delete("controls", row._id);
    return null;
  },
});

export const setPressed = internalMutation({
  args: {
    auditId: v.id("audits"),
    url: v.string(),
    complete: v.boolean(),
    message: v.union(v.string(), v.null()),
    bad: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, { auditId, url, complete, message, bad }) => {
    const route = await ctx.db
      .query("routes")
      .withIndex("by_audit_url", (q) => q.eq("auditId", auditId).eq("url", url))
      .first();
    const audit = await ctx.db.get("audits", auditId);
    if (!route || !audit) return null;
    await ctx.db.patch("routes", route._id, { pressed: complete });
    if (message) await logStep(ctx, auditId, audit.status, message, bad ? "warn" : "info");
    return null;
  },
});

/** The worst findings get a repair attempt. The rest say why they do not. */
export const chooseFindings = internalMutation({
  args: { auditId: v.id("audits") },
  returns: v.array(v.id("findings")),
  handler: async (ctx, { auditId }) => {
    const all = await ctx.db
      .query("findings")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxFindings);
    const own = all.filter((finding) => !finding.thirdParty);
    const chosen = own.slice(0, LIMITS.maxHealFindings);
    for (const finding of all) {
      if (chosen.includes(finding)) continue;
      await ctx.db.patch("findings", finding._id, {
        healStatus: "pending",
        healNote: finding.thirdParty
          ? "This comes from another company's server, so a patch to your repo cannot fix it."
          : `Anneal works on the ${LIMITS.maxHealFindings} worst findings per audit. Fix those and run Heal again.`,
      });
    }
    await logStep(
      ctx,
      auditId,
      "healing",
      chosen.length === 0
        ? "Nothing in your code needs a fix"
        : "Trying fixes in the copy of the repo, worst finding first",
    );
    return chosen.map((finding) => finding._id);
  },
});

export const setSecured = internalMutation({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) => {
    await ctx.db.patch("audits", auditId, { secured: true });
    return null;
  },
});

export const saveRaw = internalMutation({
  args: { auditId: v.id("audits"), rawStorageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { auditId, rawStorageId }) => {
    await ctx.db.patch("audits", auditId, { rawStorageId });
    return null;
  },
});

export const saveFindings = internalMutation({
  args: {
    auditId: v.id("audits"),
    findings: v.array(
      v.object({
        routeUrl: v.string(),
        findingKey: v.string(),
        severity: vSeverity,
        severityRank: v.number(),
        category: vCategory,
        summary: v.string(),
        message: v.string(),
        path: v.string(),
        occurrences: v.number(),
        thirdParty: v.boolean(),
        evidence: vEvidence,
        control: v.optional(v.string()),
        screenshotStorageId: v.optional(v.id("_storage")),
        reproTest: v.string(),
        sentryIssueId: v.optional(v.string()),
        sentryPermalink: v.optional(v.string()),
        stackTrace: v.optional(v.string()),
        stackSource: v.optional(v.union(v.literal("probe"), v.literal("sentry"))),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { auditId, findings }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit) return null;
    const findingCounts = { ...audit.findingCounts };
    const ownerCounts = { ...(audit.ownerView?.findingCounts ?? audit.findingCounts) };
    let secret = audit.ownerView !== undefined;
    const known = await ctx.db
      .query("findings")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxFindings);
    const keys = new Set(known.map((finding) => finding.findingKey));
    for (const { routeUrl, ...finding } of findings) {
      const route = await ctx.db
        .query("routes")
        .withIndex("by_audit_url", (q) => q.eq("auditId", auditId).eq("url", routeUrl))
        .first();
      if (!route || keys.has(finding.findingKey)) continue;
      ownerCounts[finding.severity]++;
      if (finding.category === "security") secret = true;
      else findingCounts[finding.severity]++;
      const screenshotStorageId = finding.screenshotStorageId ?? route.screenshotStorageId;
      await ctx.db.insert("findings", {
        ...finding,
        auditId,
        siteId: audit.siteId,
        routeId: route._id,
        pageUrl: routeUrl,
        ...(screenshotStorageId ? { screenshotStorageId } : {}),
        verified: false,
        attempts: 0,
        ...(audit.mode === "heal" ? { healStatus: "pending" as const } : {}),
      });
    }
    await ctx.db.patch("audits", auditId, {
      findingCounts,
      ...(secret
        ? { ownerView: { ...(audit.ownerView ?? { verifiedCount: audit.verifiedCount }), findingCounts: ownerCounts } }
        : {}),
    });
    return null;
  },
});

export const saveHealTarget = internalMutation({
  args: {
    auditId: v.id("audits"),
    heal: v.object({
      sandboxId: v.string(),
      baseUrl: v.string(),
      start: v.string(),
      test: v.union(v.string(), v.null()),
      baseline: v.union(v.literal("pass"), v.literal("fail"), v.literal("none")),
      deadline: v.number(),
    }),
  },
  returns: v.null(),
  handler: async (ctx, { auditId, heal }) => {
    await ctx.db.patch("audits", auditId, { heal });
    return null;
  },
});

export const saveHeal = internalMutation({
  args: {
    findingId: v.id("findings"),
    healStatus: vHealStatus,
    healNote: v.optional(v.string()),
    attempts: v.optional(v.number()),
    stackTrace: v.optional(v.string()),
    patch: v.optional(
      v.object({
        patchDiff: v.string(),
        patchStorageId: v.id("_storage"),
        patchExplanation: v.string(),
        regressionTest: v.string(),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { findingId, patch, healStatus, ...rest }) => {
    const finding = await ctx.db.get("findings", findingId);
    if (!finding) return null;
    if (patch && finding.patchStorageId) await ctx.storage.delete(finding.patchStorageId);
    const verified = healStatus === "verified";
    await ctx.db.patch("findings", findingId, { ...rest, ...patch, healStatus, verified });
    if (verified && !finding.verified) {
      const audit = await ctx.db.get("audits", finding.auditId);
      if (audit)
        await ctx.db.patch("audits", audit._id, {
          ...(finding.category === "security" ? {} : { verifiedCount: audit.verifiedCount + 1 }),
          ...(audit.ownerView
            ? { ownerView: { ...audit.ownerView, verifiedCount: audit.ownerView.verifiedCount + 1 } }
            : {}),
        });
    }
    return null;
  },
});

export const addTokens = internalMutation({
  args: { auditId: v.id("audits"), tokens: v.number() },
  returns: v.null(),
  handler: async (ctx, { auditId, tokens }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (audit) await ctx.db.patch("audits", auditId, { llmTokensUsed: audit.llmTokensUsed + tokens });
    await spendPatchTokens(ctx, tokens);
    return null;
  },
});

/** What this audit may still spend on patches: its own budget, or what is left for everyone today. */
export const patchBudget = internalQuery({
  args: { auditId: v.id("audits") },
  returns: v.number(),
  handler: async (ctx, { auditId }) => {
    const used = (await ctx.db.get("audits", auditId))?.llmTokensUsed ?? 0;
    return Math.min(LIMITS.llmTokensPerAudit - used, await patchTokensLeft(ctx));
  },
});

export const finish = internalMutation({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit) return null;
    const now = Date.now();
    const findings = await ctx.db
      .query("findings")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxFindings);
    const scoreOf = (some: typeof findings) => healthScore(some.map((finding): Severity => finding.severity));
    const score = scoreOf(findings.filter((finding) => finding.category !== "security"));
    const ownerScore = scoreOf(findings);

    const previous = await ctx.db
      .query("audits")
      .withIndex("by_site_status", (q) => q.eq("siteId", audit.siteId).eq("status", "done"))
      .order("desc")
      .first();
    const routes = await ctx.db
      .query("routes")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .take(LIMITS.maxPages);

    // Every bug this site has had. Open ones count as "previous" even when the last
    // audit did not reach their page, so a later fix is still noticed.
    const rows = new Map<string, Doc<"regressions">>();
    const recent = await ctx.db
      .query("regressions")
      .withIndex("by_site", (q) => q.eq("siteId", audit.siteId))
      .order("desc")
      .take(300);
    for (const row of recent) rows.set(row.findingKey, row);
    for (const { findingKey } of findings) {
      if (rows.has(findingKey)) continue;
      const row = await ctx.db
        .query("regressions")
        .withIndex("by_site_key", (q) => q.eq("siteId", audit.siteId).eq("findingKey", findingKey))
        .unique();
      if (row) rows.set(findingKey, row);
    }
    // A bug behind a button is gone only if the button was pressed again, and a security problem
    // only if the check ran again.
    const place = (pageUrl: string, needsPress: boolean, category?: Doc<"findings">["category"]) =>
      category === "security" ? `${pageUrl}#secured` : needsPress ? `${pageUrl}#pressed` : pageUrl;
    const isFixed = (row: Doc<"regressions">) =>
      row.fixedInAuditId !== undefined && row.reappearedInAuditId === undefined;
    const diff = diffRegressions({
      previous: [...rows.values()]
        .filter((row) => !isFixed(row))
        .map((row) => ({
          findingKey: row.findingKey,
          sourcePath: place(row.pageUrl, row.needsPress ?? false, row.category),
        })),
      current: findings.map((finding) => ({
        findingKey: finding.findingKey,
        sourcePath: place(finding.pageUrl, finding.control !== undefined, finding.category),
      })),
      known: [...rows.values()].map((row) => ({ findingKey: row.findingKey, fixed: isFixed(row) })),
      probedPaths: new Set(
        routes
          .filter((r) => r.probeStatus === "ok" || r.probeStatus === "problem")
          .flatMap((r) => [
            r.url,
            ...(r.pressed ? [place(r.url, true)] : []),
            ...(audit.secured ? [place(r.url, false, "security")] : []),
          ]),
      ),
    });
    const byKey = new Map(findings.map((finding) => [finding.findingKey, finding]));
    for (const findingKey of diff.added) {
      const finding = byKey.get(findingKey)!;
      await ctx.db.insert("regressions", {
        siteId: audit.siteId,
        findingKey,
        summary: finding.summary,
        severity: finding.severity,
        category: finding.category,
        path: finding.path,
        pageUrl: finding.pageUrl,
        ...(finding.control !== undefined ? { needsPress: true } : {}),
        firstSeenAuditId: auditId,
        updatedAt: now,
      });
    }
    for (const findingKey of diff.fixed) {
      const row = rows.get(findingKey);
      if (row) {
        await ctx.db.patch("regressions", row._id, {
          fixedInAuditId: auditId,
          reappearedInAuditId: undefined,
          updatedAt: now,
        });
      }
    }
    for (const findingKey of diff.reappeared) {
      const row = rows.get(findingKey);
      if (row) {
        await ctx.db.patch("regressions", row._id, {
          reappearedInAuditId: auditId,
          pageUrl: byKey.get(findingKey)!.pageUrl,
          updatedAt: now,
        });
      }
    }

    const isSecurity = (key: string) => (byKey.get(key) ?? rows.get(key))?.category === "security";
    const compare = (withSecurity: boolean) => {
      const count = (keys: readonly string[]) => keys.filter((key) => withSecurity || !isSecurity(key)).length;
      return {
        ...(previous ? { previousAuditId: previous._id } : {}),
        added: count(diff.added),
        fixed: count(diff.fixed),
        reappeared: count(diff.reappeared),
        persisting: count(diff.persisting),
        unchecked: count(diff.unchecked),
      };
    };
    const comparison = compare(false);
    const ownerComparison = compare(true);
    const differs = audit.ownerView !== undefined || JSON.stringify(comparison) !== JSON.stringify(ownerComparison);
    await ctx.db.patch("audits", auditId, {
      status: "done",
      score,
      finishedAt: now,
      comparison,
      ...(differs
        ? {
            ownerView: {
              ...(audit.ownerView ?? { findingCounts: audit.findingCounts, verifiedCount: audit.verifiedCount }),
              score: ownerScore,
              comparison: ownerComparison,
            },
          }
        : {}),
    });
    await ctx.db.patch("sites", audit.siteId, { lastScore: score, ownerScore });
    const change = previous
      ? ` Since the last audit: ${comparison.added} new, ${comparison.fixed} fixed, ${comparison.reappeared} back again.`
      : "";
    await logStep(ctx, auditId, "done", `Finished.${change}`);
    return null;
  },
});

export const addSandbox = internalMutation({
  args: { auditId: v.optional(v.id("audits")), runId: v.optional(v.id("runs")), sandboxId: v.string() },
  returns: v.null(),
  handler: async (ctx, { sandboxId, ...owner }) => {
    await ctx.db.insert("sandboxes", { ...owner, sandboxId, deleted: false, createdAt: Date.now() });
    return null;
  },
});

export const markSandboxDeleted = internalMutation({
  args: { sandboxId: v.string() },
  returns: v.null(),
  handler: async (ctx, { sandboxId }) => {
    const row = await ctx.db
      .query("sandboxes")
      .withIndex("by_sandbox", (q) => q.eq("sandboxId", sandboxId))
      .first();
    if (row) await ctx.db.patch("sandboxes", row._id, { deleted: true });
    return null;
  },
});

export const liveSandboxes = internalQuery({
  args: { auditId: v.optional(v.id("audits")), runId: v.optional(v.id("runs")), createdBefore: v.optional(v.number()) },
  returns: v.array(v.string()),
  handler: async (ctx, { auditId, runId, createdBefore }) => {
    const rows = runId
      ? await ctx.db
          .query("sandboxes")
          .withIndex("by_run", (q) => q.eq("runId", runId).eq("deleted", false))
          .take(20)
      : auditId
        ? await ctx.db
            .query("sandboxes")
            .withIndex("by_audit", (q) => q.eq("auditId", auditId).eq("deleted", false))
            .take(10)
        : await ctx.db
            .query("sandboxes")
            .withIndex("by_deleted", (q) => q.eq("deleted", false).lt("createdAt", createdBefore ?? 0))
            .take(50);
    return rows.map((row) => row.sandboxId);
  },
});
