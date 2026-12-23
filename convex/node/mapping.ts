"use node";
import { Firecrawl, SdkError } from "@mendable/firecrawl-js";
import { v } from "convex/values";
import { z } from "zod";
import { rankUrls } from "../../shared/ranking";
import { parseRobots } from "../../shared/robots";
import { isThirdParty, pathOf } from "../../shared/site";
import { LIMITS } from "../../shared/types";
import { isSameOrigin, normalizeOrigin, normalizePageUrl } from "../../shared/urlSafety";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { AuditError, checkEnv, requireEnv, runPhase } from "./errors";
import { safeGet } from "./net";
import { submitCloudflareScan } from "./scan";
import { explainUserSentryError, issueDetail, searchIssues, type IssueDetail } from "./sentryApi";

/** What Firecrawl extracts from each page. */
const PAGE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "The page title" },
    statusCode: { type: "number", description: "The HTTP status code of the page" },
    links: { type: "array", items: { type: "string" }, description: "Links in the main navigation, as URLs" },
    forms: {
      type: "array",
      description: "Every form on the page",
      items: {
        type: "object",
        properties: { purpose: { type: "string" }, method: { type: "string" }, fields: { type: "number" } },
        required: ["purpose"],
      },
    },
  },
  required: ["title", "links", "forms"],
};
const PageJson = z.object({
  title: z.string().nullish(),
  statusCode: z.number().nullish(),
  links: z.array(z.string()).nullish(),
  forms: z.array(z.unknown()).nullish(),
});

function firecrawlProblem(error: unknown): never {
  if (error instanceof SdkError) {
    if (error.status === 401 || error.status === 403)
      throw new AuditError("Firecrawl refused FIRECRAWL_API_KEY. Check the key.");
    if (error.status === 402) throw new AuditError("The Firecrawl account is out of credits.");
    if (error.status === 429) throw new AuditError("Firecrawl is rate limiting Anneal. Try again in a minute.");
  }
  throw error;
}

async function readUserSentry(
  ctx: ActionCtx,
  audit: Doc<"audits">,
  site: Doc<"sites">,
): Promise<(IssueDetail & { url: string })[]> {
  if (!site.userSentry) return [];
  const log = (message: string, level: "info" | "warn" = "info") =>
    ctx.runMutation(internal.pipeline.log, { auditId: audit._id, message, level });
  const { org, project, tokenRef } = site.userSentry;
  const token = await ctx.runQuery(internal.pipeline.loadSentryToken, { tokenRef });
  if (!token) return [];
  try {
    const issues = await searchIssues(org, token, `is:unresolved project:${project}`, "freq", 10);
    const details = await Promise.all(issues.map((issue) => issueDetail(org, token, issue).catch(() => null)));
    const placed = details.flatMap((detail) => {
      const url = detail?.location ? normalizePageUrl(detail.location, audit.origin) : null;
      return detail && url && isSameOrigin(url, audit.origin) ? [{ ...detail, url }] : [];
    });
    await log(
      issues.length === 0
        ? "Your Sentry project has no unresolved issues"
        : `Read ${issues.length} unresolved issues from your Sentry project. ${placed.length} point to a page on this site.`,
    );
    return placed;
  } catch (error) {
    await log(explainUserSentryError(error), "warn");
    return [];
  }
}

export const run = internalAction({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) =>
    runPhase(ctx, auditId, "mapping", "Anneal could not map this site. Try again in a few minutes.", async () => {
      const { audit, site } = await ctx.runQuery(internal.pipeline.load, { auditId });
      const host = new URL(audit.siteUrl).host;
      const log = (message: string, level: "info" | "warn" = "info") =>
        ctx.runMutation(internal.pipeline.log, { auditId, message, level });
      await ctx.runMutation(internal.pipeline.setStatus, {
        auditId,
        status: "mapping",
        message: `Checking that ${host} is safe to open`,
      });
      checkEnv(audit.mode);

      const landing = await safeGet(audit.siteUrl).catch((error: unknown) => {
        if (error instanceof AuditError) throw error;
        throw new AuditError(`${host} did not answer. Check the URL and that the site is online.`);
      });
      if (isThirdParty(landing.url, audit.siteUrl)) {
        throw new AuditError(`${host} redirects to ${new URL(landing.url).host}. Audit that URL instead.`);
      }
      const origin = normalizeOrigin(landing.url);
      await submitCloudflareScan(ctx, auditId, origin);
      const robotsFile = await safeGet(`${origin}/robots.txt`).catch(() => null);
      const robotsTxt =
        robotsFile?.status === 200 && !/^\s*</.test(robotsFile.body) ? robotsFile.body.slice(0, 100_000) : "";
      const robots = parseRobots(robotsTxt);
      const issues = await readUserSentry(ctx, { ...audit, origin }, site);

      const firecrawl = new Firecrawl({
        apiKey: requireEnv("FIRECRAWL_API_KEY"),
        ...(process.env.FIRECRAWL_API_URL ? { apiUrl: process.env.FIRECRAWL_API_URL } : {}),
      });
      await log("Mapping the site with Firecrawl");
      const scrapeOptions = {
        formats: [
          "links" as const,
          {
            type: "json" as const,
            schema: PAGE_SCHEMA,
            prompt: "Extract the page title, HTTP status code, main navigation links and every form.",
          },
        ],
        onlyMainContent: false,
      };
      // The home page comes first because its navigation decides the order of the rest.
      const [map, home] = await Promise.all([
        firecrawl.map(origin, { limit: 500, includeSubdomains: false }).catch(firecrawlProblem),
        firecrawl.scrape(origin, scrapeOptions).catch(() => null),
      ]);
      const homeJson = PageJson.safeParse(home?.json);
      const navLinks = homeJson.success ? (homeJson.data.links ?? []) : [];
      const { kept, blockedByRobots } = rankUrls({
        origin,
        mapped: [...map.links.map((link) => link.url), ...(home?.links ?? [])],
        navLinks,
        sentryUrls: issues.map((issue) => issue.url),
        robots,
        limit: LIMITS.maxPages,
      });
      if (blockedByRobots > 0) {
        await log(
          `Skipped ${blockedByRobots} ${blockedByRobots === 1 ? "page" : "pages"} that robots.txt asks us not to open`,
        );
      }
      if (kept.length === 0) {
        throw new AuditError(`${host} has no page Anneal may open. Its robots.txt blocks every one.`);
      }

      const pages = new Map<string, { title?: string; statusCode?: number; forms: number }>();
      try {
        const job = await firecrawl.batchScrape(
          kept.map((page) => page.url),
          {
            options: scrapeOptions,
            ignoreInvalidURLs: true,
            pollInterval: 2,
            timeout: 180,
          },
        );
        for (const doc of job.data) {
          const url = normalizePageUrl(doc.metadata?.sourceURL ?? doc.metadata?.url ?? "");
          if (!url) continue;
          const parsed = PageJson.safeParse(doc.json);
          const json = parsed.success ? parsed.data : {};
          const title = doc.metadata?.title ?? json.title;
          const statusCode = doc.metadata?.statusCode ?? json.statusCode;
          pages.set(url, {
            forms: json.forms?.length ?? 0,
            ...(title ? { title: title.slice(0, 300) } : {}),
            ...(statusCode ? { statusCode } : {}),
          });
        }
      } catch {
        await log("Firecrawl could not read every page. The browser visit will fill in the rest.", "warn");
      }

      // Forms are known only now, so pages that have one move ahead of the plain ones.
      const issueByUrl = new Map(issues.map((issue) => [issue.url, issue]));
      const ranked = kept
        .map((page) => ({ ...page, forms: pages.get(page.url)?.forms ?? 0 }))
        .map((page) => ({ ...page, order: page.tier <= 2 ? page.tier : page.forms > 0 ? 3 : 4 }))
        .sort((a, b) => a.order - b.order);
      await ctx.runMutation(internal.pipeline.saveMap, {
        auditId,
        origin,
        robotsTxt,
        routes: ranked.map(({ url, tier, forms }) => {
          const page = pages.get(url);
          const issue = issueByUrl.get(url);
          return {
            url,
            path: pathOf(url),
            formsCount: forms,
            source: tier === 0 ? ("sentry" as const) : ("firecrawl" as const),
            isKey: tier <= 2 || forms > 0,
            ...(page?.title ? { title: page.title } : {}),
            ...(page?.statusCode ? { statusCode: page.statusCode } : {}),
            ...(issue
              ? {
                  userIssue: {
                    id: issue.id,
                    title: issue.title,
                    ...(issue.stackTrace ? { stackTrace: issue.stackTrace } : {}),
                  },
                }
              : {}),
          };
        }),
      });
      await log(
        map.links.length > ranked.length
          ? `Found ${map.links.length} URLs and kept the ${ranked.length} that matter most`
          : `Found ${ranked.length} ${ranked.length === 1 ? "page" : "pages"}`,
      );
      return null;
    }),
});
