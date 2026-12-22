import { v, type Infer } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalQuery } from "./_generated/server";
import { isOwner, userError } from "./access";
import { vFindingDetail, vPublicAudit, vPublicControl, vPublicRoute, vPublicStep } from "./validators";

const vReport = v.object({
  generatedAt: v.number(),
  audit: vPublicAudit,
  routes: v.array(vPublicRoute),
  controls: v.array(vPublicControl),
  findings: v.array(vFindingDetail),
  steps: v.array(vPublicStep),
});

export const patchFile = internalQuery({
  args: { findingId: v.id("findings"), clientId: v.optional(v.string()) },
  returns: v.union(v.id("_storage"), v.null()),
  handler: async (ctx, { findingId, clientId }) => {
    const finding = await ctx.db.get("findings", findingId);
    if (finding?.category === "security" && !(await isOwner(ctx, finding.siteId, clientId))) return null;
    return finding?.patchStorageId ?? null;
  },
});

/** A link to the patch file, or null when the finding has no patch. */
export const getPatchDownloadUrl = action({
  args: { findingId: v.id("findings"), clientId: v.optional(v.string()) },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { findingId, clientId }): Promise<string | null> => {
    const file: Id<"_storage"> | null = await ctx.runQuery(internal.reports.patchFile, { findingId, clientId });
    return file ? await ctx.storage.getUrl(file) : null;
  },
});

/**
 * Everything about one audit in a single JSON document. People pass this file on,
 * so it never holds security findings, not even for the owner.
 */
export const getAuditReport = action({
  args: { auditId: v.id("audits") },
  returns: vReport,
  handler: async (ctx, { auditId }): Promise<Infer<typeof vReport>> => {
    const [audit, routes, summaries, controls] = await Promise.all([
      ctx.runQuery(api.audits.getAudit, { auditId }),
      ctx.runQuery(api.audits.listRoutes, { auditId }),
      ctx.runQuery(api.audits.listFindings, { auditId }),
      ctx.runQuery(api.audits.listControls, { auditId }),
    ]);
    if (!audit) throw userError("not_found", "That audit does not exist.");
    const details = await Promise.all(
      summaries.map((finding) => ctx.runQuery(api.audits.getFinding, { findingId: finding._id })),
    );
    const steps: Infer<typeof vPublicStep>[] = [];
    let cursor: string | null = null;
    // Page through the log. An audit writes a few hundred steps at most.
    for (let i = 0; i < 20; i++) {
      const page: { page: Infer<typeof vPublicStep>[]; isDone: boolean; continueCursor: string } = await ctx.runQuery(
        api.audits.listSteps,
        { auditId, paginationOpts: { cursor, numItems: 200 } },
      );
      steps.push(...page.page);
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    return {
      generatedAt: Date.now(),
      audit,
      routes,
      controls,
      findings: details.filter((finding) => finding !== null),
      steps,
    };
  },
});
