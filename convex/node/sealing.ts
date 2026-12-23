"use node";
import { v } from "convex/values";
import { leakedValue, type ProofCapsule } from "../../shared/proofCapsule";
import { makeKeyPair, seal } from "../../shared/seal";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { vProofCapsule } from "../validators";

/** Makes sure Anneal has a signing key, then returns the secret half for signing. */
async function signingKey(ctx: ActionCtx): Promise<{ publicKey: string; secretKey: string; alg: string }> {
  const existing = await ctx.runQuery(internal.capsules.currentKey, {});
  if (existing) return existing;
  const { publicKey, secretKey } = makeKeyPair();
  await ctx.runMutation(internal.capsules.storeKey, { publicKey, secretKey, alg: "ML-DSA-65" });
  return { publicKey, secretKey, alg: "ML-DSA-65" };
}

/** Builds Anneal's key on first use, so the published key exists before any audit seals anything. */
export const ensureKey = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await signingKey(ctx);
    return null;
  },
});

/**
 * Seals one confirmed finding into a capsule and stores it. The caller passes the capsule and the
 * raw values that must never appear inside it, so a last check refuses to seal a leaky capsule.
 */
export const sealFinding = internalAction({
  args: {
    auditId: v.id("audits"),
    findingId: v.optional(v.id("findings")),
    capsule: vProofCapsule,
    forbidden: v.array(v.string()),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { auditId, findingId, capsule, forbidden }): Promise<string | null> => {
    const leak = leakedValue(capsule as ProofCapsule, forbidden);
    if (leak) throw new Error("refused to seal: a raw value was left in the capsule");
    const { secretKey } = await signingKey(ctx);
    const sealed = seal(capsule as ProofCapsule, secretKey);
    await ctx.runMutation(internal.capsules.saveCapsule, {
      auditId,
      ...(findingId ? { findingId: findingId as Id<"findings"> } : {}),
      category: capsule.category,
      summary: capsule.finding.summary,
      digest: sealed.digest,
      sealed,
    });
    return sealed.digest;
  },
});
