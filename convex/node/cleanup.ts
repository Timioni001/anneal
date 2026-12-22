"use node";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { captureBackendError } from "./errors";
import { closeSandbox } from "./sandbox";

export const deleteForAudit = internalAction({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) => {
    const ids = await ctx.runQuery(internal.pipeline.liveSandboxes, { auditId });
    await Promise.all(ids.map((id) => closeSandbox(ctx, id)));
    return null;
  },
});

/** Catches anything an audit left behind, for example after an outage. */
export const sweep = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const ids = await ctx.runQuery(internal.pipeline.liveSandboxes, { createdBefore: Date.now() - 60 * 60_000 });
    for (const id of ids) await closeSandbox(ctx, id);
    return null;
  },
});

export const reportError = internalAction({
  args: { message: v.string(), auditId: v.optional(v.id("audits")) },
  returns: v.null(),
  handler: async (_ctx, { message, auditId }) => {
    await captureBackendError(new Error(message), "workflow", auditId);
    return null;
  },
});
