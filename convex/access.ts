import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

/** An error the UI can show as it is. */
export function userError(code: string, message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code, message });
}

export function checkClientId(clientId: string): void {
  if (!/^[\w-]{20,64}$/.test(clientId)) {
    throw userError("bad_client", "This browser has no valid id. Reload the page and try again.");
  }
}

/** Only the browser that added a site can change it or start audits on it. */
export async function requireOwnSite(
  ctx: QueryCtx | MutationCtx,
  siteId: Id<"sites">,
  clientId: string,
): Promise<Doc<"sites">> {
  checkClientId(clientId);
  const site = await ctx.db.get("sites", siteId);
  if (!site || site.clientId !== clientId) {
    throw userError(
      "not_yours",
      "Only the browser that added this site can change it. Add the site here to audit it yourself.",
    );
  }
  return site;
}

/** 122 random bits, without dashes. */
export const randomToken = (): string => crypto.randomUUID().replaceAll("-", "");
