"use node";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";

/**
 * Asks Cloudflare URL Scanner for an independent scan of the target and stores the result link.
 * Best-effort recon: if CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID is unset, or the call fails,
 * the audit carries on without it. Unlisted, so an audited site does not turn up in public searches.
 */
export async function submitCloudflareScan(ctx: ActionCtx, auditId: Id<"audits">, url: string): Promise<void> {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!token || !account) return;
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/urlscanner/v2/scan`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, visibility: "Unlisted" }),
    });
    if (!response.ok) return;
    const json = (await response.json()) as { uuid?: string; result?: string };
    if (json.uuid && json.result) {
      await ctx.runMutation(internal.sponsors.saveScan, { auditId, uuid: json.uuid, resultUrl: json.result });
    }
  } catch {
    // Recon enrichment only; never fail the audit over it.
  }
}
