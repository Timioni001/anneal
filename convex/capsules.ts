import { v } from "convex/values";
import { CATEGORY_NAMES } from "../shared/proofCapsule";
import { isOwner } from "./access";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { vCapsuleCategory, vSealedCapsule } from "./validators";

/** The published half of a sealed capsule a verifier needs. Never the secret key. */
const publicCapsule = (row: Doc<"capsules">) => ({
  digest: row.digest,
  category: row.category,
  categoryName: CATEGORY_NAMES[row.category],
  summary: row.summary,
  createdAt: row.createdAt,
  sealed: row.sealed,
});

/** Stores a new signing key and returns the one in use. Two audits may race here: the first key wins. */
export const storeKey = internalMutation({
  args: { publicKey: v.string(), secretKey: v.string(), alg: v.string() },
  returns: v.object({ publicKey: v.string(), secretKey: v.string(), alg: v.string() }),
  handler: async (ctx, key) => {
    const row = await ctx.db.query("sealKeys").withIndex("by_created").order("desc").first();
    if (row) return { publicKey: row.publicKey, secretKey: row.secretKey, alg: row.alg };
    await ctx.db.insert("sealKeys", { ...key, createdAt: Date.now() });
    return key;
  },
});

/** The current signing key, secret included. Internal only: no public function returns this. */
export const currentKey = internalQuery({
  args: {},
  returns: v.union(v.object({ publicKey: v.string(), secretKey: v.string(), alg: v.string() }), v.null()),
  handler: async (ctx) => {
    const row = await ctx.db.query("sealKeys").withIndex("by_created").order("desc").first();
    return row ? { publicKey: row.publicKey, secretKey: row.secretKey, alg: row.alg } : null;
  },
});

export const saveCapsule = internalMutation({
  args: {
    auditId: v.id("audits"),
    findingId: v.optional(v.id("findings")),
    category: vCapsuleCategory,
    summary: v.string(),
    digest: v.string(),
    sealed: vSealedCapsule,
  },
  returns: v.id("capsules"),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("capsules")
      .withIndex("by_digest", (q) => q.eq("digest", args.digest))
      .first();
    if (existing) return existing._id;
    return await ctx.db.insert("capsules", { ...args, createdAt: Date.now() });
  },
});

/** Anneal's published signing key, so anyone can confirm a capsule came from this deployment. */
export const publishedKey = query({
  args: {},
  returns: v.union(v.object({ publicKey: v.string(), alg: v.string() }), v.null()),
  handler: async (ctx) => {
    const row = await ctx.db.query("sealKeys").withIndex("by_created").order("desc").first();
    return row ? { publicKey: row.publicKey, alg: row.alg } : null;
  },
});

const vPublicCapsule = v.object({
  digest: v.string(),
  category: vCapsuleCategory,
  categoryName: v.string(),
  summary: v.string(),
  createdAt: v.number(),
  sealed: vSealedCapsule,
});

/** One sealed capsule by its digest, for the verify page and for sharing. Public by design. */
export const byDigest = query({
  args: { digest: v.string() },
  returns: v.union(vPublicCapsule, v.null()),
  handler: async (ctx, { digest }) => {
    const row = await ctx.db
      .query("capsules")
      .withIndex("by_digest", (q) => q.eq("digest", digest))
      .first();
    return row ? publicCapsule(row) : null;
  },
});

/**
 * Every sealed capsule of one audit, for the report. Capsules come from security findings, so only
 * the browser that owns the site sees the list here. Anyone can still verify a single capsule by its
 * digest once the owner shares it (see byDigest).
 */
export const forAudit = query({
  args: { auditId: v.id("audits"), clientId: v.optional(v.string()) },
  returns: v.array(vPublicCapsule),
  handler: async (ctx, { auditId, clientId }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit || !(await isOwner(ctx, audit.siteId, clientId))) return [];
    const rows = await ctx.db
      .query("capsules")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .collect();
    return rows.map(publicCapsule);
  },
});

export const listForAudit = internalQuery({
  args: { auditId: v.id("audits") },
  returns: v.array(v.object({ digest: v.string() })),
  handler: async (ctx, { auditId }): Promise<{ digest: string }[]> => {
    const rows = await ctx.db
      .query("capsules")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .collect();
    return rows.map((row) => ({ digest: row.digest }));
  },
});

export type CapsuleId = Id<"capsules">;
