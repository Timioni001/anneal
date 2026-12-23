"use node";
import * as Sentry from "@sentry/node";
import { v } from "convex/values";
import {
  groupErrors,
  matchesUserIssue,
  mergeByIssue,
  stepsFor,
  summarize,
  type GroupedError,
} from "../../shared/grouping";
import { buildReproTest } from "../../shared/reproTest";
import { findingKey } from "../../shared/fingerprint";
import { buildSecurityCapsule } from "../../shared/securityCapsule";
import { severityRank } from "../../shared/severity";
import { pathOf } from "../../shared/site";
import { LIMITS, type PageResult, type RawError } from "../../shared/types";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { AuditError, captureBackendError, createSentryClient, requireEnv, runPhase } from "./errors";
import type { ProbeOutput } from "./probeRunner";
import { resolveEventGroup, searchIssues, SentryApiError } from "./sentryApi";

const LEVEL = { critical: "fatal", high: "error", medium: "warning", low: "info" } as const;

/** Sends every raw error. Returns one event id per finding key, used to look up its group. */
async function sendToSentry(
  groups: readonly GroupedError[],
  tags: { auditId: string; siteId: string; environment: string },
): Promise<Map<string, string>> {
  const client = createSentryClient(requireEnv("SENTRY_DSN"), 1000);
  const eventIds = new Map<string, string>();
  for (const group of groups) {
    for (const error of group.errors) {
      const scope = new Sentry.Scope();
      scope.setClient(client);
      const [type, ...rest] = error.message.split(": ");
      const isException = error.kind === "uncaught" && rest.length > 0;
      const frames = error.stack ? Sentry.defaultStackParser(error.stack) : [];
      const eventId = client.captureEvent(
        {
          level: LEVEL[group.severity],
          environment: tags.environment,
          // The site id keeps two sites with the same bug in separate issues.
          fingerprint: [tags.siteId, ...group.fingerprint],
          tags: {
            audit_id: tags.auditId,
            site_id: tags.siteId,
            route: pathOf(error.pageUrl).slice(0, 200),
            category: error.category,
            finding_key: group.key,
          },
          request: { url: error.pageUrl },
          exception: {
            values: [
              {
                type: isException ? type! : error.category,
                value: isException ? rest.join(": ") : summarize(error),
                ...(frames.length ? { stacktrace: { frames } } : {}),
              },
            ],
          },
        },
        {},
        scope,
      );
      eventIds.set(group.key, eventId);
    }
  }
  const sent = await client.close(20_000);
  if (!sent) throw new Error("Sentry did not accept every event in time");
  return eventIds;
}

/** Sentry processes events in the background, so this polls until each one has a group. */
async function readGroups(
  org: string,
  token: string,
  eventIds: ReadonlyMap<string, string>,
): Promise<{ issueOf: Map<string, string>; missing: number }> {
  const issueOf = new Map<string, string>();
  const waiting = new Map(eventIds);
  const deadline = Date.now() + 90_000;
  while (waiting.size > 0 && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 3000));
    const batch = [...waiting];
    for (let i = 0; i < batch.length; i += 5) {
      await Promise.all(
        batch.slice(i, i + 5).map(async ([key, eventId]) => {
          const issue = await resolveEventGroup(org, token, eventId);
          if (issue) {
            issueOf.set(key, issue);
            waiting.delete(key);
          }
        }),
      );
    }
  }
  return { issueOf, missing: waiting.size };
}

/** Sends the errors to Sentry, reads its groups back and saves one finding for each. */
export async function groupAndSave(
  ctx: ActionCtx,
  audit: Doc<"audits">,
  errors: readonly RawError[],
  pages: readonly PageResult[],
  /** Leaves the counts out of the public log. */
  quiet = false,
): Promise<void> {
  const auditId = audit._id;
  const routes = await ctx.runQuery(internal.pipeline.loadRoutes, { auditId });
  const log = (message: string, level: "info" | "warn" = "info") =>
    ctx.runMutation(internal.pipeline.log, { auditId, message, level });
  const keyPages = new Set(routes.filter((route) => route.isKey).map((route) => route.url));
  const local = groupErrors(errors, keyPages);
  const org = requireEnv("SENTRY_ORG");
  const project = requireEnv("SENTRY_FINDINGS_PROJECT");
  const token = requireEnv("SENTRY_AUTH_TOKEN");
  const eventIds = await sendToSentry(local, { auditId, siteId: audit.siteId, environment: "audit" });

  let groups = local;
  let issueOf = new Map<string, string>();
  const permalinks = new Map<string, string>();
  try {
    const read = await readGroups(org, token, eventIds);
    issueOf = read.issueOf;
    groups = mergeByIssue(local, issueOf);
    const issues = await searchIssues(org, token, `project:${project} audit_id:${auditId}`, "date");
    for (const issue of issues) if (issue.permalink) permalinks.set(issue.id, issue.permalink);
    if (read.missing > 0) {
      await log(`Sentry has not processed ${read.missing} of the errors yet, so Anneal grouped those itself`, "warn");
    }
  } catch (error) {
    if (!(error instanceof SentryApiError)) throw error;
    if (error.status === 401 || error.status === 403) {
      throw new AuditError("Sentry refused SENTRY_AUTH_TOKEN. It needs the org:read and event:read scopes.");
    }
    await log("Sentry could not be read, so Anneal grouped the errors itself", "warn");
  }

  const pageByUrl = new Map(pages.map((page) => [page.url, page]));
  const routeByUrl = new Map(routes.map((route) => [route.url, route]));
  const findings = groups
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, LIMITS.maxFindings)
    .map((group) => {
      const first = group.errors[0]!;
      const page = pageByUrl.get(first.pageUrl);
      const userIssue = group.errors
        .map((error) => ({ error, issue: routeByUrl.get(error.pageUrl)?.userIssue }))
        .find(({ error, issue }) => issue && matchesUserIssue(error, issue.title))?.issue;
      // The user's own trace comes from real visitors, often with source maps applied.
      const stackTrace = userIssue?.stackTrace ?? first.stack;
      const issueId = issueOf.get(group.key);
      const permalink = issueId ? permalinks.get(issueId) : undefined;
      return {
        routeUrl: first.pageUrl,
        findingKey: group.key,
        severity: group.severity,
        severityRank: severityRank(group.severity),
        category: first.category,
        summary: summarize(first),
        message: first.message.slice(0, 2000),
        path: first.path,
        occurrences: group.errors.length,
        thirdParty: first.thirdParty,
        evidence: {
          steps: stepsFor(first, page),
          consoleLines: (page?.consoleLines ?? []).slice(0, 20),
          ...(first.exchange
            ? {
                request: {
                  method: first.exchange.method,
                  url: first.exchange.url,
                  ...(first.exchange.resourceType ? { resourceType: first.exchange.resourceType } : {}),
                },
                response: {
                  ...(first.exchange.status !== undefined ? { status: first.exchange.status } : {}),
                  ...(first.exchange.failure ? { failure: first.exchange.failure } : {}),
                },
              }
            : {}),
        },
        ...(first.control ? { control: first.control.label } : {}),
        ...(first.screenshotId ? { screenshotStorageId: first.screenshotId as Id<"_storage"> } : {}),
        reproTest: buildReproTest({
          kind: first.kind,
          category: first.category,
          origin: audit.origin,
          pagePath: pathOf(first.pageUrl),
          message: first.message,
          slowMs: LIMITS.slowPageMs,
          ...(first.control ? { control: first.control } : {}),
          ...(first.security ? { security: first.security } : {}),
          ...(first.exchange ? { resourceUrl: first.exchange.url } : {}),
        }),
        ...(issueId ? { sentryIssueId: issueId } : {}),
        ...(permalink ? { sentryPermalink: permalink } : {}),
        ...(stackTrace
          ? {
              stackTrace: stackTrace.slice(0, 8000),
              stackSource: userIssue?.stackTrace ? ("sentry" as const) : ("probe" as const),
            }
          : {}),
      };
    });
  await ctx.runMutation(internal.pipeline.saveFindings, { auditId, findings });
  if (quiet) return;
  await log(
    issueOf.size > 0
      ? `Sentry grouped ${errors.length} ${errors.length === 1 ? "error" : "errors"} into ${findings.length} ${findings.length === 1 ? "finding" : "findings"}`
      : `Grouped ${errors.length} errors into ${findings.length} findings`,
  );
}

/**
 * Seals each confirmed security finding into a Proof Capsule. The finding is already proven: the
 * probe saw the secret, the open answer or the readable cookie on a site whose owner is verified,
 * and `stepsFor` writes the steps to see it again. The capsule holds only that masked, repeatable
 * record, never a raw secret, and the signing key stays in the backend.
 */
async function sealSecurity(ctx: ActionCtx, audit: Doc<"audits">, security: readonly RawError[]): Promise<void> {
  const auditId = audit._id;
  const findings = await ctx.runQuery(internal.pipeline.loadFindings, { auditId });
  const idByKey = new Map(findings.map((finding) => [finding.findingKey, finding._id]));
  const sandboxId = audit.heal?.sandboxId ?? "watch";
  const finishedAt = Date.now();
  const seen = new Set<string>();
  let sealed = 0;
  for (const error of security) {
    const key = findingKey(error.category, error.path, error.message);
    if (seen.has(key)) continue;
    seen.add(key);
    const capsule = buildSecurityCapsule(error, audit.origin, sandboxId, finishedAt, `${auditId}:${key}`);
    if (!capsule) continue;
    const findingId = idByKey.get(key);
    try {
      await ctx.runAction(internal.node.sealing.sealFinding, {
        auditId,
        ...(findingId ? { findingId } : {}),
        capsule,
        forbidden: [],
      });
      sealed++;
    } catch (error) {
      // The finding is already saved. A missing seal must not cost the owner the audit.
      await captureBackendError(error, "sealing", auditId);
    }
  }
  if (sealed > 0) {
    await ctx.runMutation(internal.pipeline.log, {
      auditId,
      message: `Sealed ${sealed} ${sealed === 1 ? "finding" : "findings"} into a verifiable proof capsule`,
    });
  }
}

export const run = internalAction({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) =>
    runPhase(ctx, auditId, "grouping", "The errors could not be grouped. Start the audit again.", async () => {
      const { audit } = await ctx.runQuery(internal.pipeline.load, { auditId });
      const blob = audit.rawStorageId ? await ctx.storage.get(audit.rawStorageId) : null;
      if (!blob) throw new Error("probe output is missing");
      const probe = JSON.parse(await blob.text()) as ProbeOutput;
      const errors: RawError[] = [...probe.pages.flatMap((page) => page.errors), ...probe.links, ...probe.pressed];
      await ctx.runMutation(internal.pipeline.setStatus, {
        auditId,
        status: "grouping",
        message:
          errors.length === 0
            ? "No errors to group"
            : `Sending ${errors.length} ${errors.length === 1 ? "error" : "errors"} to Sentry`,
      });
      if (errors.length > 0) await groupAndSave(ctx, audit, errors, probe.pages);
      if (probe.security.length > 0) {
        await groupAndSave(ctx, audit, probe.security, [], true);
        await sealSecurity(ctx, audit, probe.security);
      }
      return null;
    }),
});
