/**
 * End-to-end check against a running Convex deployment.
 *
 *   npm run check:audit -- https://example.com
 *   npm run check:audit -- https://example.com https://github.com/owner/repo
 *
 * With a repo it runs Heal, otherwise Watch. Exits 1 if the audit fails.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const [url, repoUrl] = process.argv.slice(2);
const deployment = process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL;
if (!url || !deployment) {
  console.error(
    url ? "CONVEX_URL is not set. Run npx convex dev first." : "Usage: npm run check:audit -- <url> [github repo]",
  );
  process.exit(2);
}

const client = new ConvexHttpClient(deployment);
/** Set ANNEAL_CLIENT_ID to a browser's id to see the audit under My sites there. */
const clientId = process.env.ANNEAL_CLIENT_ID ?? `check-${randomUUID()}`;

async function main(): Promise<number> {
  const siteId = await client.mutation(api.sites.createSite, { url: url!, clientId, ...(repoUrl ? { repoUrl } : {}) });
  const { auditId, shareSlug } = await client.mutation(api.audits.startAudit, {
    siteId,
    clientId,
    mode: repoUrl ? "heal" : "watch",
  });
  console.log(`Audit ${auditId}, share link /a/${shareSlug}\n`);

  let printed = 0;
  for (;;) {
    const audit = await client.query(api.audits.getAudit, { auditId });
    const steps = await client.query(api.audits.listSteps, {
      auditId,
      paginationOpts: { cursor: null, numItems: 500 },
    });
    const fresh = steps.page.slice(printed);
    printed += fresh.length;
    for (const step of fresh) {
      const mark = step.level === "error" ? "x" : step.level === "warn" ? "!" : " ";
      console.log(`${new Date(step.at).toISOString().slice(11, 19)} ${mark} ${step.phase.padEnd(8)} ${step.message}`);
    }
    if (audit && (audit.status === "done" || audit.status === "failed") && fresh.length === 0) break;
    await new Promise((done) => setTimeout(done, 1000));
  }

  const report = await client.action(api.reports.getAuditReport, { auditId });
  const { audit, routes, findings } = report;
  console.log(
    `\n${audit.status}, score ${audit.score ?? "none"}, ${routes.length} routes, ${findings.length} findings\n`,
  );
  for (const finding of findings) {
    console.log(`[${finding.severity}] ${finding.summary}`);
    console.log(`  page        ${finding.pageUrl}`);
    console.log(`  seen        ${finding.occurrences} times`);
    console.log(`  sentry      ${finding.sentryIssueId ?? "grouped locally"} ${finding.sentryPermalink ?? ""}`);
    console.log(`  screenshot  ${finding.screenshotUrl ? "yes" : "no"}`);
    console.log(`  repro test  ${finding.reproTest.split("\n").length} lines`);
    if (finding.healStatus) console.log(`  heal        ${finding.healStatus}: ${finding.healNote ?? ""}`);
    if (finding.patchDiff) console.log(finding.patchDiff.replace(/^/gm, "    "));
  }
  return audit.status === "done" ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof ConvexError ? (error.data as { message: string }).message : error);
    process.exit(1);
  },
);
