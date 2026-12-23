import { v } from "convex/values";
import { briefingScript } from "../shared/briefing";
import { CATEGORY_NAMES } from "../shared/proofCapsule";
import { isOwner, requireOwnSite, userError } from "./access";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { enforceLimit } from "./limits";
import { vSeverityCounts } from "./validators";

/** Lets the owner use a paid extra, and counts it against the limits. Throws for anyone else. */
export const claim = internalMutation({
  args: { auditId: v.id("audits"), clientId: v.string(), what: v.union(v.literal("email"), v.literal("voice")) },
  returns: v.null(),
  handler: async (ctx, { auditId, clientId, what }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit) throw userError("gone", "That audit is gone.");
    await requireOwnSite(ctx, audit.siteId, clientId);
    await enforceLimit(ctx, what === "email" ? "emailPerClient" : "voicePerClient", clientId);
    await enforceLimit(ctx, what === "email" ? "emailsGlobal" : "voicesGlobal");
    return null;
  },
});

/** Which extras this deployment has a key for, so the report only offers what works. */
export const available = query({
  args: {},
  returns: v.object({ email: v.boolean(), voice: v.boolean() }),
  handler: () => ({
    email: Boolean(process.env.RESEND_API_KEY?.trim()),
    voice: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
  }),
});

/** The spoken briefing's words, built from the audit's own counts and sealed capsules. */
export const briefing = internalQuery({
  args: { auditId: v.id("audits") },
  returns: v.union(v.object({ origin: v.string(), script: v.string() }), v.null()),
  handler: async (ctx, { auditId }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit) return null;
    const capsules = await ctx.db
      .query("capsules")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .collect();
    const provenCategories = [...new Set(capsules.map((capsule) => CATEGORY_NAMES[capsule.category]))];
    const script = briefingScript({
      origin: audit.origin,
      findingCounts: audit.findingCounts,
      provenCategories,
      securityCount: capsules.length,
      secured: audit.secured ?? false,
    });
    return { origin: audit.origin, script };
  },
});

export const saveVoice = internalMutation({
  args: { auditId: v.id("audits"), storageId: v.id("_storage"), script: v.string() },
  returns: v.null(),
  handler: async (ctx, { auditId, storageId, script }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (audit?.voice) await ctx.storage.delete(audit.voice.storageId);
    await ctx.db.patch("audits", auditId, { voice: { storageId, script, createdAt: Date.now() } });
    return null;
  },
});

/** The generated briefing's audio URL and words, for the owner to play. */
export const voice = query({
  args: { auditId: v.id("audits"), clientId: v.optional(v.string()) },
  returns: v.union(v.object({ url: v.union(v.string(), v.null()), script: v.string() }), v.null()),
  handler: async (ctx, { auditId, clientId }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit?.voice || !(await isOwner(ctx, audit.siteId, clientId))) return null;
    return { url: await ctx.storage.getUrl(audit.voice.storageId), script: audit.voice.script };
  },
});

export const saveScan = internalMutation({
  args: { auditId: v.id("audits"), uuid: v.string(), resultUrl: v.string() },
  returns: v.null(),
  handler: async (ctx, { auditId, uuid, resultUrl }) => {
    await ctx.db.patch("audits", auditId, { scan: { uuid, resultUrl, submittedAt: Date.now() } });
    return null;
  },
});

/** The Cloudflare URL Scanner result link for this audit, shown to everyone. */
export const scan = query({
  args: { auditId: v.id("audits") },
  returns: v.union(v.object({ resultUrl: v.string() }), v.null()),
  handler: async (ctx, { auditId }) => {
    const audit = await ctx.db.get("audits", auditId);
    return audit?.scan ? { resultUrl: audit.scan.resultUrl } : null;
  },
});

export const emailData = internalQuery({
  args: { auditId: v.id("audits") },
  returns: v.union(
    v.object({ origin: v.string(), shareSlug: v.string(), findingCounts: vSeverityCounts, capsuleCount: v.number() }),
    v.null(),
  ),
  handler: async (ctx, { auditId }) => {
    const audit = await ctx.db.get("audits", auditId);
    if (!audit) return null;
    const capsules = await ctx.db
      .query("capsules")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .collect();
    return {
      origin: audit.origin,
      shareSlug: audit.shareSlug,
      findingCounts: audit.ownerView?.findingCounts ?? audit.findingCounts,
      capsuleCount: capsules.length,
    };
  },
});

/** The sealed capsules of one audit, for the email's verify links. Internal to the email action. */
export const emailCapsules = internalQuery({
  args: { auditId: v.id("audits") },
  returns: v.array(v.object({ digest: v.string(), summary: v.string(), categoryName: v.string() })),
  handler: async (ctx, { auditId }) => {
    const capsules = await ctx.db
      .query("capsules")
      .withIndex("by_audit", (q) => q.eq("auditId", auditId))
      .collect();
    return capsules.map((capsule) => ({
      digest: capsule.digest,
      summary: capsule.summary,
      categoryName: CATEGORY_NAMES[capsule.category],
    }));
  },
});
