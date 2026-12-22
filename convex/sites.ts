import { v } from "convex/values";
import { checkRepoUrl, checkUrl, normalizeOrigin } from "../shared/urlSafety";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { checkClientId, randomToken, requireOwnSite, userError } from "./access";
import { enforceLimit } from "./limits";
import { vPublicSite, vRecheck } from "./validators";
import { publicSite } from "./views";

function parseRepo(repoUrl: string | undefined): string | undefined {
  if (repoUrl === undefined || !repoUrl.trim()) return undefined;
  const repo = checkRepoUrl(repoUrl);
  if (!repo.ok) throw userError("bad_repo", repo.reason);
  return repo.url;
}

/**
 * Adds a site for this browser. Calling it again for the same origin returns the
 * same site and updates its repo when one is given.
 */
export const createSite = mutation({
  args: { url: v.string(), repoUrl: v.optional(v.string()), clientId: v.string() },
  returns: v.id("sites"),
  handler: async (ctx, args) => {
    checkClientId(args.clientId);
    const target = checkUrl(args.url);
    if (!target.ok) throw userError("bad_url", target.reason);
    const repoUrl = parseRepo(args.repoUrl);
    const normalizedOrigin = normalizeOrigin(target.url);
    const existing = await ctx.db
      .query("sites")
      .withIndex("by_client_origin", (q) => q.eq("clientId", args.clientId).eq("normalizedOrigin", normalizedOrigin))
      .unique();
    if (existing) {
      if (repoUrl && repoUrl !== existing.repoUrl) await ctx.db.patch("sites", existing._id, { repoUrl });
      return existing._id;
    }
    await enforceLimit(ctx, "createSite", args.clientId);
    return await ctx.db.insert("sites", {
      url: target.url.toString(),
      normalizedOrigin,
      ...(repoUrl ? { repoUrl } : {}),
      ownerVerified: false,
      verificationToken: randomToken(),
      verificationStatus: "unverified",
      recheckSchedule: "off",
      clientId: args.clientId,
      createdAt: Date.now(),
    });
  },
});

export const getSite = query({
  args: { siteId: v.id("sites"), clientId: v.optional(v.string()) },
  returns: v.union(vPublicSite, v.null()),
  handler: async (ctx, { siteId, clientId }) => {
    const site = await ctx.db.get("sites", siteId);
    return site ? publicSite(site, clientId) : null;
  },
});

/** The sites this browser added, newest first. */
export const listSites = query({
  args: { clientId: v.string() },
  returns: v.array(vPublicSite),
  handler: async (ctx, { clientId }) => {
    const sites = await ctx.db
      .query("sites")
      .withIndex("by_client_origin", (q) => q.eq("clientId", clientId))
      .take(100);
    return sites.sort((a, b) => b.createdAt - a.createdAt).map((site) => publicSite(site, clientId));
  },
});

export const setRecheck = mutation({
  args: { siteId: v.id("sites"), schedule: vRecheck, clientId: v.string() },
  returns: v.null(),
  handler: async (ctx, { siteId, schedule, clientId }) => {
    await requireOwnSite(ctx, siteId, clientId);
    await ctx.db.patch("sites", siteId, { recheckSchedule: schedule });
    return null;
  },
});

/** Returns the token to publish, and both places it can go. The token stays the same between calls. */
export const requestVerification = mutation({
  args: { siteId: v.id("sites"), clientId: v.string() },
  returns: v.object({ token: v.string(), metaTag: v.string(), fileUrl: v.string(), fileContents: v.string() }),
  handler: async (ctx, { siteId, clientId }) => {
    const site = await requireOwnSite(ctx, siteId, clientId);
    const token = site.verificationToken;
    return {
      token,
      metaTag: `<meta name="anneal-verification" content="${token}">`,
      fileUrl: `${site.normalizedOrigin}/.well-known/anneal.txt`,
      fileContents: token,
    };
  },
});

/** Starts the check. The result arrives on getSite as verificationStatus. */
export const checkVerification = mutation({
  args: { siteId: v.id("sites"), clientId: v.string() },
  returns: v.null(),
  handler: async (ctx, { siteId, clientId }) => {
    const site = await requireOwnSite(ctx, siteId, clientId);
    if (site.verificationStatus === "checking") return null;
    await enforceLimit(ctx, "verify", clientId);
    await ctx.db.patch("sites", siteId, { verificationStatus: "checking" });
    await ctx.scheduler.runAfter(0, internal.node.verification.check, { siteId });
    return null;
  },
});

/** Links the user's own Sentry project, or unlinks it when `sentry` is null. */
export const linkSentry = mutation({
  args: {
    siteId: v.id("sites"),
    clientId: v.string(),
    sentry: v.union(v.object({ org: v.string(), project: v.string(), token: v.string() }), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { siteId, clientId, sentry }) => {
    const site = await requireOwnSite(ctx, siteId, clientId);
    const previous = site.userSentry?.tokenRef;
    if (!sentry) {
      await ctx.db.patch("sites", siteId, { userSentry: undefined });
    } else {
      const org = sentry.org.trim().toLowerCase();
      const project = sentry.project.trim().toLowerCase();
      const token = sentry.token.trim();
      const slug = /^[a-z0-9][a-z0-9_-]{0,99}$/;
      if (!slug.test(org) || !slug.test(project)) {
        throw userError("bad_sentry", "Use the org and project slugs from your Sentry URL, like acme and web-app.");
      }
      if (!/^[\x21-\x7e]{20,500}$/.test(token)) {
        throw userError("bad_sentry", "That does not look like a Sentry auth token. Copy it again from Sentry.");
      }
      const tokenRef = await ctx.db.insert("credentials", { siteId, token });
      await ctx.db.patch("sites", siteId, { userSentry: { org, project, tokenRef } });
    }
    if (previous) await ctx.db.delete("credentials", previous);
    return null;
  },
});

export const getForVerification = internalQuery({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }): Promise<{ origin: string; token: string } | null> => {
    const site: Doc<"sites"> | null = await ctx.db.get("sites", siteId);
    return site ? { origin: site.normalizedOrigin, token: site.verificationToken } : null;
  },
});

export const setVerification = internalMutation({
  args: { siteId: v.id("sites"), verified: v.boolean(), message: v.string() },
  returns: v.null(),
  handler: async (ctx, { siteId, verified, message }) => {
    await ctx.db.patch("sites", siteId, {
      ownerVerified: verified,
      verificationStatus: verified ? "verified" : "failed",
      verificationMessage: message,
    });
    return null;
  },
});
