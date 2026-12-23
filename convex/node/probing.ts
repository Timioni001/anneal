"use node";
import { v } from "convex/values";
import { parseRobots } from "../../shared/robots";
import { wasCutOff } from "../../shared/site";
import { LIMITS, type PageResult } from "../../shared/types";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction } from "../_generated/server";
import { AuditError, runPhase } from "./errors";
import { pressEvents } from "./pressing";
import { runProbe } from "./probeRunner";
import { closeSandbox, openSandbox } from "./sandbox";

function describePage(page: PageResult): string {
  if (page.outcome === "skipped") return `Skipped ${page.path}. ${page.skipReason ?? "It could not be opened"}.`;
  if (page.outcome === "ok")
    return `${page.path} is healthy${page.loadMs ? ` (${(page.loadMs / 1000).toFixed(1)} s)` : ""}`;
  const count = page.errors.length;
  return `${page.path} has ${count} ${count === 1 ? "problem" : "problems"}`;
}

export const run = internalAction({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) =>
    runPhase(ctx, auditId, "probing", "The browser sandbox stopped working. Start the audit again.", async () => {
      const { audit, site } = await ctx.runQuery(internal.pipeline.load, { auditId });
      const routes = await ctx.runQuery(internal.pipeline.loadRoutes, { auditId });
      const log = (message: string, level: "info" | "warn" = "info") =>
        ctx.runMutation(internal.pipeline.log, { auditId, message, level });
      await ctx.runMutation(internal.pipeline.setStatus, {
        auditId,
        status: "probing",
        message: "Starting a Daytona sandbox",
      });
      const sandbox = await openSandbox(ctx, { auditId }, "probe", log);
      try {
        await log(
          `Opening ${routes.length} ${routes.length === 1 ? "page" : "pages"} in Chromium, one a second${site.ownerVerified ? ", then pressing every button. Nothing it tries to save gets through" : ", read-only"}`,
        );
        const output = await runProbe(
          sandbox,
          "probe",
          {
            origin: audit.origin,
            urls: routes.map((route) => route.url),
            readOnly: true,
            press: site.ownerVerified,
            secure: site.ownerVerified,
            allowHosts: [],
            robots: parseRobots(audit.robotsTxt ?? ""),
            maxMs: LIMITS.probePhaseMs,
            maxLinkChecks: LIMITS.maxLinkChecks,
          },
          {
            ...pressEvents(ctx, auditId, sandbox),
            onPage: async (page, outDir) => {
              let screenshotStorageId: Id<"_storage"> | undefined;
              if (page.screenshot) {
                const image = await sandbox.fs.downloadFile(`${outDir}/${page.screenshot}`).catch(() => null);
                if (image)
                  screenshotStorageId = await ctx.storage.store(
                    new Blob([new Uint8Array(image)], { type: "image/jpeg" }),
                  );
              }
              await ctx.runMutation(internal.pipeline.savePage, {
                auditId,
                url: page.url,
                outcome: page.outcome,
                message: describePage(page),
                level: page.outcome === "ok" ? "info" : "warn",
                problemCount: page.errors.length,
                ...(page.status !== undefined ? { statusCode: page.status } : {}),
                ...(page.title ? { title: page.title } : {}),
                ...(page.loadMs !== undefined ? { loadMs: page.loadMs } : {}),
                ...(page.skipReason ? { skipReason: page.skipReason } : {}),
                ...(screenshotStorageId ? { screenshotStorageId } : {}),
              });
            },
          },
        );
        if (wasCutOff(output.pages))
          throw new AuditError(
            `Anneal's sandbox was not allowed to reach ${new URL(audit.origin).host}, so nothing was checked. The site itself answered a moment ago. The sandbox provider limits which sites it can open.`,
          );
        if (output.linksChecked > 0) {
          await log(
            `Checked ${output.linksChecked} more linked ${output.linksChecked === 1 ? "page" : "pages"}. ${output.links.length === 0 ? "None are dead" : `${output.links.length} dead`}.`,
            output.links.length > 0 ? "warn" : "info",
          );
        }
        if (output.timedOut) await log("The 10-minute limit was reached, so some pages were not opened", "warn");
        const blocked = output.pages.reduce((sum, page) => sum + page.blockedWrites, 0);
        if (blocked > 0) await log(`Stopped ${blocked} requests that could have changed something on the site`);
        if (!site.ownerVerified && output.controls > 0)
          await log(
            `Found ${output.controls} buttons and did not press them. Anneal does that once you verify that the site is yours`,
          );
        // The log is public, so it never says what the check found.
        if (site.ownerVerified)
          await log(
            output.secured
              ? "Checked for leaked keys, open files and private data. Only the owner sees that result"
              : "The security check ran out of time",
            output.secured ? "info" : "warn",
          );
        if (output.secured) await ctx.runMutation(internal.pipeline.setSecured, { auditId });
        const raw = await ctx.storage.store(new Blob([JSON.stringify(output)], { type: "application/json" }));
        await ctx.runMutation(internal.pipeline.saveRaw, { auditId, rawStorageId: raw });
      } finally {
        await closeSandbox(ctx, sandbox.id);
      }
      return null;
    }),
});
