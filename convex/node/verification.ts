"use node";
import { v } from "convex/values";
import { hasMetaToken } from "../../shared/verification";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { safeGet } from "./net";

export const check = internalAction({
  args: { siteId: v.id("sites") },
  returns: v.null(),
  handler: async (ctx, { siteId }) => {
    const site = await ctx.runQuery(internal.sites.getForVerification, { siteId });
    if (!site) return null;
    const host = new URL(site.origin).host;
    const sameSite = (url: string) => new URL(url).host.replace(/^www\./, "") === host.replace(/^www\./, "");
    const [file, home] = await Promise.all([
      safeGet(`${site.origin}/.well-known/anneal.txt`, 4096).catch(() => null),
      safeGet(site.origin).catch(() => null),
    ]);
    // A redirect to someone else's host proves nothing about this one.
    const byFile = file?.status === 200 && sameSite(file.url) && file.body.trim() === site.token;
    const byTag = home !== null && sameSite(home.url) && hasMetaToken(home.body, site.token);
    const message = byFile
      ? "Verified with the file at /.well-known/anneal.txt."
      : byTag
        ? "Verified with the meta tag on the home page."
        : home === null && file === null
          ? `${host} did not answer. Check that it is online, then try again.`
          : `The token was not found on ${host}. Publish the meta tag or the file, then try again.`;
    await ctx.runMutation(internal.sites.setVerification, { siteId, verified: byFile || byTag, message });
    return null;
  },
});
