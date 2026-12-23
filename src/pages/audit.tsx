import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronRight, Download, ExternalLink, Link2, Mail, RotateCw, ShieldCheck, Volume2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import { Link, useLocation, useSearchParams } from "wouter";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { ControlOutcome } from "@shared/press";
import { Activity } from "@/components/activity";
import { CategoryIcon } from "@/components/category-icon";
import { Missing } from "@/components/boundary";
import { DotGrid } from "@/components/dot-grid";
import { Gauge } from "@/components/gauge";
import { HealBadge } from "@/components/heal-badge";
import { HeatPanel } from "@/components/heat-panel";
import { PhaseTrack } from "@/components/phase-track";
import {
  Button,
  Card,
  cx,
  Empty,
  LinkButton,
  Loading,
  SeverityTag,
  Skeleton,
  TabPanel,
  Tabs,
  useCopy,
} from "@/components/ui";
import { clientId, errorMessage } from "@/lib/client";
import { duration, hostOf, isRunning, longDate, OUTCOME_LABEL, plural, STATUS_LABEL } from "@/lib/format";
import { download } from "@/lib/download";
import { useTitle } from "@/lib/use-title";

type PublicAudit = NonNullable<FunctionReturnType<typeof api.audits.getAudit>>;
type Finding = FunctionReturnType<typeof api.audits.listFindings>[number];
type RouteRow = FunctionReturnType<typeof api.audits.listRoutes>[number];

function Elapsed({ audit }: { audit: PublicAudit }) {
  const [now, setNow] = useState(() => Date.now());
  const running = isRunning(audit.status);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return <span className="tabular-nums">{duration((audit.finishedAt ?? now) - audit.startedAt)}</span>;
}

/** What the metal does: hot while it works and for bad scores, cooled steel for good ones. */
function heatOf(audit: PublicAudit): number {
  if (isRunning(audit.status) || audit.score === null) return 1;
  const open = 100 - audit.score;
  return Math.min(1, open / 30);
}

function headline(audit: PublicAudit, findings: number): string {
  if (audit.status === "failed") return "The audit stopped early";
  if (isRunning(audit.status)) return STATUS_LABEL[audit.status];
  if (findings === 0) return "Nothing broke";
  return audit.verifiedCount > 0
    ? `${plural(findings, "problem")} found, ${plural(audit.verifiedCount, "fix", "fixes")} verified`
    : `${plural(findings, "problem")} found`;
}

function FindingRow({ finding, slug }: { finding: Finding; slug: string }) {
  return (
    <li>
      <Link
        href={`/a/${slug}/f/${finding._id}`}
        className="group flex items-center gap-4 rounded-md border border-line bg-card p-4 transition duration-200 ease-out hover:border-ink"
      >
        <CategoryIcon category={finding.category} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-medium break-words">{finding.summary}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
            <SeverityTag severity={finding.severity} />
            {finding.healStatus && <HealBadge status={finding.healStatus} />}
            <span className="text-sm text-ink-2">
              {finding.occurrences > 1 ? `Seen ${finding.occurrences} times` : "Seen once"}
              {finding.thirdParty ? ", third party" : ""}
              {finding.category === "security" ? ", only you can see this" : ""}
            </span>
          </span>
        </span>
        <ChevronRight
          aria-hidden
          className="size-5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}

type Capsule = FunctionReturnType<typeof api.capsules.forAudit>[number];

function CapsuleRow({ capsule }: { capsule: Capsule }) {
  return (
    <li className="rounded-md border border-line bg-card p-4">
      <div className="flex items-start gap-4">
        <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-steel" />
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">{capsule.summary}</p>
          <p className="mt-1 text-sm text-ink-2">
            {capsule.categoryName} · sealed {longDate(capsule.createdAt)}
          </p>
          <p className="mt-1 truncate font-mono text-xs text-ink-3">{capsule.digest}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <LinkButton href={`/verify?d=${capsule.digest}`}>
          <ShieldCheck className="size-4" /> Verify
        </LinkButton>
        <Button
          variant="ghost"
          onClick={() =>
            download(
              `anneal-proof-${capsule.digest.slice(0, 12)}.json`,
              JSON.stringify(capsule.sealed, null, 2),
              "application/json",
            )
          }
        >
          <Download className="size-4" /> Download proof
        </Button>
      </div>
    </li>
  );
}

function Capsules({ capsules }: { capsules: Capsule[] | undefined }) {
  if (!capsules) return <Skeleton className="h-48" />;
  if (capsules.length === 0)
    return (
      <Empty title="No proofs yet">
        Each security finding gets one. The security check runs once you have proved the site is yours.
      </Empty>
    );
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Send someone the file or the verify link. They can check that Anneal issued it and that nothing changed.
      </p>
      <ul className="space-y-3">
        {capsules.map((capsule) => (
          <CapsuleRow key={capsule.digest} capsule={capsule} />
        ))}
      </ul>
    </div>
  );
}

function Pages({ routes }: { routes: RouteRow[] | undefined }) {
  if (!routes) return <Skeleton className="h-72" />;
  if (routes.length === 0) return <Empty title="No pages yet">Pages appear here once the site has been mapped.</Empty>;
  return (
    <ul className="divide-y divide-line">
      {routes.map((route) => (
        <li key={route._id} className="flex items-center gap-4 py-3">
          <span
            aria-hidden
            className={cx(
              "size-2.5 shrink-0 rounded-full",
              route.probeStatus === "ok"
                ? "bg-ink"
                : route.probeStatus === "problem"
                  ? "bg-high-fill"
                  : "border-2 border-line-2",
            )}
          />
          <span className="min-w-0 flex-1">
            <a
              href={route.url}
              target="_blank"
              rel="noreferrer"
              className="block truncate py-1 font-mono text-[0.875rem] underline-offset-4 hover:underline"
            >
              {route.path}
            </a>
            <span className="block truncate text-sm text-ink-2">
              {route.probeStatus === "skipped"
                ? `Skipped. ${route.skipReason ?? ""}`
                : (route.title ?? "Untitled page")}
              {route.source === "sentry" ? " (from your Sentry)" : ""}
            </span>
          </span>
          <span className="shrink-0 text-right text-sm text-ink-2 tabular-nums">
            {route.problemCount > 0 && (
              <span className="block font-medium text-high">{plural(route.problemCount, "problem")}</span>
            )}
            {route.probeStatus === "pending"
              ? "Waiting"
              : route.loadMs !== null
                ? `${(route.loadMs / 1000).toFixed(1)} s`
                : (route.statusCode ?? "")}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Control = FunctionReturnType<typeof api.audits.listControls>[number];

const TONE: Partial<Record<ControlOutcome, string>> = {
  dead: "text-high",
  breaks: "text-high",
  works: "text-steel",
  held: "text-steel",
};
/** Broken ones first. */
const ORDER: readonly ControlOutcome[] = ["dead", "breaks", "works", "held", "quiet", "listed", "skipped"];

function Buttons({
  controls,
  routes,
  audit,
}: {
  controls: Control[] | undefined;
  routes: RouteRow[] | undefined;
  audit: PublicAudit;
}) {
  if (!controls || !routes) return <Skeleton className="h-72" />;
  if (controls.length === 0)
    return (
      <Empty title={isRunning(audit.status) ? "No buttons yet" : "No buttons found"}>
        {isRunning(audit.status)
          ? "Buttons appear here once every page has been opened."
          : "The pages Anneal opened have links and text, and no buttons to press."}
      </Empty>
    );
  const count = (...outcomes: ControlOutcome[]) => controls.filter((c) => outcomes.includes(c.outcome)).length;
  const path = new Map(routes.map((route) => [route._id, route.path]));
  const pressed = controls.length - count("listed", "skipped");
  return (
    <>
      {pressed === 0 && count("listed") > 0 ? (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-prose">
            <span className="block font-medium">
              Anneal found {plural(count("listed"), "button")} and pressed none.
            </span>
            <span className="text-ink-2">
              Once you prove the site is yours, it presses them and checks for leaked keys and private data.
            </span>
          </p>
          <LinkButton href={`/s/${audit.siteId}?tab=settings`} variant="primary">
            Verify this site
          </LinkButton>
        </Card>
      ) : (
        <p className="mb-4 text-ink-2">
          Pressed {plural(pressed, "button")}: {count("dead")} {count("dead") === 1 ? "does" : "do"} nothing,{" "}
          {count("breaks")} {count("breaks") === 1 ? "breaks" : "break"}. Anything a button tried to save was stopped.
        </p>
      )}
      <ul className="divide-y divide-line">
        {[...controls]
          .sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome))
          .map((control) => (
            <li key={control._id} className="flex items-start justify-between gap-4 py-3">
              <span className="min-w-0">
                <span className="block font-medium break-words">{control.label}</span>
                <span className="block text-sm break-words text-ink-2">
                  <span className="font-mono text-[0.8125rem]">{path.get(control.routeId)}</span>
                  {control.note ? ` · ${control.note}` : ""}
                </span>
              </span>
              <span className={cx("shrink-0 text-right text-sm font-medium", TONE[control.outcome] ?? "text-ink-2")}>
                {OUTCOME_LABEL[control.outcome]}
              </span>
            </li>
          ))}
      </ul>
    </>
  );
}

function Changes({ audit }: { audit: PublicAudit }) {
  const change = audit.comparison;
  if (!change?.previousAuditId) return null;
  const rows = [
    ["New", change.added],
    ["Back again", change.reappeared],
    ["Still open", change.persisting],
    ["Fixed", change.fixed],
    ["Not checked this time", change.unchecked],
  ] as const;
  return (
    <Card>
      <h2 className="text-heading">Since the last audit</h2>
      <dl className="mt-3 divide-y divide-line">
        {rows
          .filter(([label, count]) => count > 0 || label === "New" || label === "Fixed")
          .map(([label, count]) => (
            <div key={label} className="flex justify-between py-2">
              <dt className="text-ink-2">{label}</dt>
              <dd className="font-medium tabular-nums">{count}</dd>
            </div>
          ))}
      </dl>
    </Card>
  );
}

function Reporting({ audit }: { audit: PublicAudit }) {
  const scan = useQuery(api.sponsors.scan, { auditId: audit._id });
  const voice = useQuery(api.sponsors.voice, audit.isOwner ? { auditId: audit._id, clientId: clientId() } : "skip");
  const can = useQuery(api.sponsors.available, {});
  const makeVoice = useAction(api.node.voice.generate);
  const sendEmail = useAction(api.node.email.emailReport);
  const [speaking, setSpeaking] = useState(false);
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState("");

  const canSpeak = audit.isOwner && (can?.voice || voice?.url);
  const canMail = audit.isOwner && can?.email;
  if (!canSpeak && !canMail && !scan) return null;

  const speak = () => {
    setSpeaking(true);
    makeVoice({ auditId: audit._id, clientId: clientId() })
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setSpeaking(false));
  };
  const mail = (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    sendEmail({ auditId: audit._id, to: email, clientId: clientId() })
      .then(() => {
        toast.success("Report sent");
        setEmail("");
      })
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setSending(false));
  };

  return (
    <Card className="space-y-4">
      <h2 className="text-heading">Report</h2>
      {canSpeak && (
        <div className="space-y-2">
          {voice?.url ? (
            <>
              <audio controls src={voice.url} className="w-full" />
              <p className="text-sm text-ink-2">{voice.script}</p>
            </>
          ) : (
            <Button busy={speaking} onClick={speak}>
              <Volume2 className="size-4" /> {speaking ? "Generating…" : "Hear the briefing"}
            </Button>
          )}
        </div>
      )}
      {canMail && (
        <form className="flex gap-2" onSubmit={mail}>
          <input
            type="email"
            aria-label="Send the report to"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-bg-2 px-3 py-2 text-sm outline-none focus:border-ink-3"
          />
          <Button type="submit" busy={sending}>
            <Mail className="size-4" /> Email
          </Button>
        </form>
      )}
      {scan && (
        <a
          href={scan.resultUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-sm text-steel underline"
        >
          Independent scan by Cloudflare URL Scanner <ExternalLink className="size-4" />
        </a>
      )}
    </Card>
  );
}

function Actions({ audit }: { audit: PublicAudit }) {
  const [, navigate] = useLocation();
  const site = useQuery(api.sites.getSite, { siteId: audit.siteId, clientId: clientId() });
  const startAudit = useMutation(api.audits.startAudit);
  const getReport = useAction(api.reports.getAuditReport);
  const [copied, copy] = useCopy();
  const [busy, setBusy] = useState<"run" | "report" | null>(null);
  const running = isRunning(audit.status);
  const attempt = (kind: "run" | "report", work: () => Promise<unknown>) => {
    setBusy(kind);
    work()
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setBusy(null));
  };
  return (
    <div className="flex flex-wrap gap-2">
      {!running && site?.canManage && (
        <Button
          variant="light"
          busy={busy === "run"}
          onClick={() =>
            attempt("run", async () => {
              const next = await startAudit({ siteId: audit.siteId, mode: audit.mode, clientId: clientId() });
              navigate(`/a/${next.shareSlug}`);
            })
          }
        >
          {busy !== "run" && <RotateCw aria-hidden className="size-4" />} Run it again
        </Button>
      )}
      <Button variant="glass" onClick={() => copy(`${location.origin}/a/${audit.shareSlug}`)}>
        <Link2 aria-hidden className="size-4" /> <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
      </Button>
      {!running && (
        <Button
          variant="glass"
          busy={busy === "report"}
          onClick={() =>
            attempt("report", async () => {
              const report = await getReport({ auditId: audit._id });
              download(`anneal-${hostOf(audit.siteUrl)}.json`, JSON.stringify(report, null, 2), "application/json");
            })
          }
        >
          {busy !== "report" && <Download aria-hidden className="size-4" />} Report
        </Button>
      )}
    </div>
  );
}

type Tab = "findings" | "proofs" | "buttons" | "pages" | "activity";

function Body({ audit, slug }: { audit: PublicAudit; slug: string }) {
  const running = isRunning(audit.status);
  const auditId: Id<"audits"> = audit._id;
  const findings = useQuery(api.audits.listFindings, { auditId, clientId: clientId() });
  const routes = useQuery(api.audits.listRoutes, { auditId });
  const controls = useQuery(api.audits.listControls, { auditId });
  const capsules = useQuery(api.capsules.forAudit, { auditId, clientId: clientId() });
  const [params, setParams] = useSearchParams();
  const total = Object.values(audit.findingCounts).reduce((sum, count) => sum + count, 0);
  const asked = params.get("tab");
  const tab: Tab =
    asked === "findings" ||
    (asked === "proofs" && audit.isOwner) ||
    asked === "buttons" ||
    asked === "pages" ||
    asked === "activity"
      ? asked
      : total === 0 && audit.status !== "done"
        ? "activity"
        : "findings";
  const current =
    audit.status === "probing" ? routes?.find((route) => route.probeStatus === "pending")?._id : undefined;
  return (
    <div className="shell mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="order-2 min-w-0 lg:order-1">
        <h2 className="sr-only">Results</h2>
        <Tabs
          label="Results"
          value={tab}
          onChange={(value) => setParams({ tab: value }, { replace: true })}
          tabs={[
            { value: "findings", label: "Findings", count: total },
            ...(audit.isOwner
              ? [{ value: "proofs" as const, label: "Proofs", ...(capsules ? { count: capsules.length } : {}) }]
              : []),
            { value: "buttons", label: "Buttons", ...(controls ? { count: controls.length } : {}) },
            { value: "pages", label: "Pages", count: audit.pagesFound },
            { value: "activity", label: "Activity" },
          ]}
        />
        <TabPanel tab={tab}>
          {tab === "activity" ? (
            <Activity auditId={auditId} running={running} />
          ) : tab === "proofs" ? (
            <Capsules capsules={capsules} />
          ) : tab === "buttons" ? (
            <Buttons controls={controls} routes={routes} audit={audit} />
          ) : tab === "pages" ? (
            <Pages routes={routes} />
          ) : !findings ? (
            <>
              <Loading label="Loading the findings" />
              <Skeleton className="h-72" />
            </>
          ) : findings.length > 0 ? (
            <ul className="space-y-3">
              {findings.map((finding) => (
                <FindingRow key={finding._id} finding={finding} slug={slug} />
              ))}
            </ul>
          ) : running ? (
            <Empty title="No findings yet">
              Problems show up here once every page has been opened and the errors are grouped.
            </Empty>
          ) : audit.status === "failed" ? (
            <Empty title="No findings">
              The audit stopped before it could report any. The Activity tab shows how far it got.
            </Empty>
          ) : (
            <Empty title="Nothing broke">
              Anneal opened {plural(audit.pagesProbed, "page")} and saw no crash, failed request, dead link, missing
              file or dead button. Turn on the daily re-check to hear when that changes.
            </Empty>
          )}
        </TabPanel>
      </div>
      <aside className={cx("space-y-4 lg:order-2", running ? "order-1" : "order-3")}>
        <Card>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-heading">Pages</h2>
            <p className="text-sm text-ink-2 tabular-nums">
              {audit.pagesProbed} of {audit.pagesFound}
            </p>
          </div>
          {routes?.length ? (
            <DotGrid
              dots={routes.map((route) => ({
                id: route._id,
                path: route.path,
                status: route.probeStatus,
                problems: route.problemCount,
              }))}
              {...(current ? { current } : {})}
            />
          ) : (
            <p className="text-ink-2">{running ? "Looking for pages." : "No page was opened."}</p>
          )}
        </Card>
        <Changes audit={audit} />
        {audit.status === "done" && <Reporting audit={audit} />}
        <p className="px-1 text-sm text-ink-2">
          Anyone with this link can see the findings, including error traces and patches.
          {audit.isOwner &&
            " Security findings are the exception: only this browser sees them, and the report leaves them out."}
        </p>
      </aside>
    </div>
  );
}

export default function Audit({ slug }: { slug: string }) {
  const audit = useQuery(api.audits.getAudit, { shareSlug: slug, clientId: clientId() });
  useTitle(audit ? `Audit of ${hostOf(audit.siteUrl)}` : "Audit");
  if (audit === undefined) {
    return (
      <div className="shell pt-4">
        <Loading label="Loading the audit" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    );
  }
  if (audit === null)
    return (
      <Missing title="This audit does not exist">
        The link may be incomplete. Ask for it again, or start your own audit.
      </Missing>
    );
  const running = isRunning(audit.status);
  const total = Object.values(audit.findingCounts).reduce((sum, count) => sum + count, 0);
  return (
    <>
      <div className="mx-auto w-[min(80rem,100%-1rem)] sm:w-[min(80rem,100%-2rem)]">
        <HeatPanel heat={heatOf(audit)} className="p-5 sm:p-8 lg:p-10">
          <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-3 text-night-muted">
                <Link
                  href={`/s/${audit.siteId}`}
                  className="inline-flex min-h-11 items-center font-medium break-all text-night-ink underline underline-offset-4"
                >
                  {hostOf(audit.siteUrl)}
                </Link>
                <span>
                  {audit.mode === "heal"
                    ? "Heal audit"
                    : audit.trigger === "scheduled"
                      ? "Daily re-check"
                      : "Watch audit"}
                </span>
              </p>
              <h1 className="mt-2 text-title">{headline(audit, total)}</h1>
              <p className="mt-2 text-night-muted">
                {longDate(audit.startedAt)}, {running ? "running for " : "took "}
                <Elapsed audit={audit} />
              </p>
              {audit.error && (
                <p role="alert" className="mt-4 max-w-prose rounded-md border border-night-line bg-night/80 p-4">
                  {audit.error}
                </p>
              )}
              <div className="mt-6">
                <Actions audit={audit} />
              </div>
            </div>
            {running ? (
              <div className="w-full lg:w-96 lg:rounded-lg lg:bg-night/80 lg:p-5">
                <PhaseTrack status={audit.status} mode={audit.mode} />
              </div>
            ) : (
              audit.score !== null && (
                <div className="rounded-lg bg-night/80 p-5">
                  <Gauge score={audit.score} night className="mx-auto w-56" />
                </div>
              )
            )}
          </div>
        </HeatPanel>
      </div>
      <Body audit={audit} slug={slug} />
      {audit.status === "failed" && (
        <div className="shell mt-6">
          <LinkButton href={audit.siteUrl}>
            Open the site <ExternalLink aria-hidden className="size-4" />
          </LinkButton>
        </div>
      )}
    </>
  );
}
