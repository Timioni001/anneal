import { useMutation, useQuery } from "convex/react";
import { ChevronRight, ExternalLink, Play, Wrench } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Link, useLocation, useSearchParams } from "wouter";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { AuditMode } from "@shared/types";
import { Missing } from "@/components/boundary";
import { Calendar } from "@/components/calendar";
import { CategoryIcon } from "@/components/category-icon";
import { Gauge } from "@/components/gauge";
import { ScoreHistory, type ScorePoint } from "@/components/score-history";
import type { PublicSite } from "@/components/site-card";
import { SiteSettings } from "@/components/site-settings";
import { Button, Card, cx, Empty, Loading, SeverityTag, Skeleton, TabPanel, Tabs } from "@/components/ui";
import { clientId, errorMessage } from "@/lib/client";
import { hostOf, isRunning, longDate, plural, STATUS_LABEL, timeAgo } from "@/lib/format";
import { useTitle } from "@/lib/use-title";

function RunButtons({ site }: { site: PublicSite }) {
  const [, navigate] = useLocation();
  const startAudit = useMutation(api.audits.startAudit);
  const [busy, setBusy] = useState<AuditMode | null>(null);
  const run = (mode: AuditMode) => {
    setBusy(mode);
    startAudit({ siteId: site._id, mode, clientId: clientId() }).then(
      ({ shareSlug }) => navigate(`/a/${shareSlug}`),
      (error: unknown) => {
        toast.error(errorMessage(error));
        setBusy(null);
      },
    );
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" busy={busy === "watch"} disabled={busy !== null} onClick={() => run("watch")}>
        {busy !== "watch" && <Play aria-hidden className="size-4" />} Start Watch audit
      </Button>
      {site.repoUrl && (
        <Button busy={busy === "heal"} disabled={busy !== null} onClick={() => run("heal")}>
          {busy !== "heal" && <Wrench aria-hidden className="size-4" />} Start Heal audit
        </Button>
      )}
    </div>
  );
}

const STATE = {
  open: { label: "Open", tone: "text-high" },
  reappeared: { label: "Back again", tone: "text-critical" },
  fixed: { label: "Fixed", tone: "text-steel" },
} as const;

function Bugs({ siteId }: { siteId: Id<"sites"> }) {
  const bugs = useQuery(api.audits.getRegressions, { siteId, clientId: clientId() });
  if (!bugs) return <Skeleton className="h-64" />;
  if (bugs.length === 0)
    return (
      <Empty title="No bugs on record">
        Every problem an audit finds is tracked here, so you can see when it is fixed and whether it comes back.
      </Empty>
    );
  const order = { reappeared: 0, open: 1, fixed: 2 };
  const worst = { critical: 0, high: 1, medium: 2, low: 3 };
  return (
    <ul className="divide-y divide-line">
      {[...bugs]
        .sort((a, b) => order[a.state] - order[b.state] || worst[a.severity] - worst[b.severity])
        .map((bug) => (
          <li key={bug._id} className="flex items-center gap-4 py-4">
            <CategoryIcon category={bug.category} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 font-medium break-words">{bug.summary}</span>
              <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className={cx("font-medium", STATE[bug.state].tone)}>{STATE[bug.state].label}</span>
                <SeverityTag severity={bug.severity} />
                <span className="text-ink-2">{timeAgo(bug.updatedAt)}</span>
              </span>
            </span>
          </li>
        ))}
    </ul>
  );
}

type Tab = "history" | "bugs" | "settings";

export default function Site({ siteId: raw }: { siteId: string }) {
  const siteId = raw as Id<"sites">;
  const site = useQuery(api.sites.getSite, { siteId, clientId: clientId() });
  const audits = useQuery(api.audits.listAudits, { siteId, limit: 90, clientId: clientId() });
  const [params, setParams] = useSearchParams();
  useTitle(site ? hostOf(site.url) : "Site");
  if (site === undefined || audits === undefined) {
    return (
      <div className="shell space-y-4 pt-8">
        <Loading label="Loading the site" />
        <Skeleton className="h-52" />
        <Skeleton className="h-80" />
      </div>
    );
  }
  if (site === null)
    return (
      <Missing title="This site does not exist">
        The link may be incomplete. Open the site from your list instead.
      </Missing>
    );

  const points: ScorePoint[] = audits
    .flatMap((audit) =>
      audit.score === null ? [] : [{ id: audit._id, slug: audit.shareSlug, at: audit.startedAt, score: audit.score }],
    )
    .reverse();
  const asked = params.get("tab");
  const tab: Tab = asked === "bugs" || (asked === "settings" && site.canManage) ? asked : "history";
  return (
    <div className="shell pt-6 sm:pt-10">
      <div className="grid gap-4 md:grid-cols-[1fr_auto]">
        <div className="flex min-w-0 flex-col justify-between gap-6 py-2">
          <div className="min-w-0">
            <h1 className="text-title break-words">{hostOf(site.url)}</h1>
            <a
              href={site.url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-ink-2 underline-offset-4 hover:text-ink hover:underline"
            >
              Open the site <ExternalLink aria-hidden className="size-4" />
            </a>
          </div>
          {site.canManage ? (
            <RunButtons site={site} />
          ) : (
            <p className="max-w-prose text-sm text-ink-2">
              You are viewing this site. Only the browser that added it can start audits or change its settings.
            </p>
          )}
        </div>
        <Card className="flex justify-center md:w-80">
          <Gauge score={site.lastScore} />
        </Card>
      </div>

      <div className="mt-8">
        <Tabs
          label="Site"
          value={tab}
          onChange={(value) => setParams({ tab: value }, { replace: true })}
          tabs={[
            { value: "history", label: "History" },
            { value: "bugs", label: "Bugs" },
            ...(site.canManage ? [{ value: "settings" as const, label: "Settings" }] : []),
          ]}
        />
        <TabPanel tab={tab}>
          {tab === "bugs" ? (
            <Bugs siteId={siteId} />
          ) : tab === "settings" ? (
            <SiteSettings site={site} />
          ) : audits.length === 0 ? (
            <Empty title="No audits yet">
              Start one to get a first score. Each audit adds a point to this site's history.
            </Empty>
          ) : (
            <div className="space-y-4">
              {points.length > 0 && (
                <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] lg:items-start">
                  <Card>
                    <h2 className="mb-2 text-heading">Score</h2>
                    {points.length > 1 ? (
                      <ScoreHistory points={points} />
                    ) : (
                      <p className="max-w-prose text-ink-2">
                        The first audit scored {points[0]!.score}. Run another one, or turn on the daily re-check, to
                        see how the score moves.
                      </p>
                    )}
                  </Card>
                  <Card>
                    <h2 className="sr-only">Days checked</h2>
                    <Calendar points={points} />
                  </Card>
                </div>
              )}
              <h2 className="pt-4 text-heading">Audits</h2>
              <ul className="divide-y divide-line border-t border-line">
                {audits.map((audit) => {
                  const found = Object.values(audit.findingCounts).reduce((sum, count) => sum + count, 0);
                  return (
                    <li key={audit._id}>
                      <Link href={`/a/${audit.shareSlug}`} className="group flex min-h-16 items-center gap-4 py-3">
                        <span className="w-12 shrink-0 font-display text-2xl font-semibold tabular-nums">
                          {audit.score ?? "--"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium group-hover:underline group-hover:underline-offset-4">
                            {longDate(audit.startedAt)}
                          </span>
                          <span className="block text-sm text-ink-2">
                            {audit.mode === "heal" ? "Heal" : "Watch"}
                            {audit.trigger === "scheduled" ? ", daily re-check" : ""},{" "}
                            {audit.status === "done"
                              ? found === 0
                                ? "nothing broke"
                                : plural(found, "problem")
                              : STATUS_LABEL[audit.status].toLowerCase()}
                          </span>
                        </span>
                        {isRunning(audit.status) && (
                          <span aria-hidden className="size-2.5 animate-pulse-soft rounded-full bg-high-fill" />
                        )}
                        <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </TabPanel>
      </div>
    </div>
  );
}
