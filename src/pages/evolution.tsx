import { useQuery } from "convex/react";
import { Check, Download, ExternalLink, Link2, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { Speed } from "@shared/evolve";
import { Missing } from "@/components/boundary";
import { FamilyTree, TreeLegend } from "@/components/family-tree";
import { HeatPanel } from "@/components/heat-panel";
import { Race } from "@/components/race";
import { Card, CopyButton, cx, Diff, LinkButton, Loading, Skeleton } from "@/components/ui";
import {
  ancestry,
  bestLabel,
  gainLabel,
  heatOf,
  RUN_LABEL,
  runIsOver,
  seconds,
  size,
  splitDiff,
  VERSION_LABEL,
  type Run,
  type Version,
} from "@/lib/evolve";
import { clock, duration, plural } from "@/lib/format";
import { useTitle } from "@/lib/use-title";

const METRICS: { key: keyof Speed; label: string; show: (value: number) => string }[] = [
  { key: "lcp", label: "Main content", show: seconds },
  { key: "fcp", label: "First paint", show: seconds },
  { key: "blocked", label: "Frozen by scripts", show: seconds },
  { key: "bytes", label: "Download", show: size },
];

function Compare({ caption, before, after }: { caption: string; before: Speed; after: Speed }) {
  return (
    <table className="w-full text-left text-[0.9375rem]">
      <caption className="sr-only">{caption}</caption>
      <thead className="text-sm text-ink-2">
        <tr>
          <th className="pb-2 font-medium">
            <span className="sr-only">What was measured</span>
          </th>
          <th className="pb-2 text-right font-medium">Original</th>
          <th className="pb-2 text-right font-medium">This version</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {METRICS.map(({ key, label, show }) => (
          <tr key={key}>
            <th className="py-2.5 font-medium">{label}</th>
            <td className="py-2.5 text-right font-mono text-ink-2 tabular-nums">{show(before[key])}</td>
            <td
              className={cx(
                "py-2.5 text-right font-mono tabular-nums",
                after[key] < before[key] * 0.97 && "text-steel",
              )}
            >
              {show(after[key])}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PatchText({ url }: { url: string }) {
  const [loaded, setLoaded] = useState<{ url: string; text: string } | null>(null);
  useEffect(() => {
    let current = true;
    fetch(url)
      .then((response) => response.text())
      .then(
        (text) => current && setLoaded({ url, text }),
        () => current && setLoaded({ url, text: "The patch could not be loaded. Reload the page to try again." }),
      );
    return () => void (current = false);
  }, [url]);
  if (loaded?.url !== url) return <Skeleton className="h-40" />;
  const { code, binary } = splitDiff(loaded.text);
  return (
    <>
      {binary > 0 && <p className="mb-3 text-ink-2">{plural(binary, "image")} replaced by smaller ones.</p>}
      {code && <Diff text={code} />}
    </>
  );
}

function Details({ version, run, inWinner }: { version: Version; run: Run; inWinner: boolean }) {
  const best = version._id === run.bestId;
  return (
    <Card className="min-w-0">
      <p className="text-sm text-ink-2">
        {version.generation === 0
          ? "Where it started"
          : `Generation ${version.generation}, machine ${version.machine + 1}`}
      </p>
      <h2 className="mt-1 text-heading">{version.title}</h2>
      {version.generation > 0 && (
        <p className={cx("mt-1 font-medium", best || version.status === "better" ? "text-steel" : "text-ink-2")}>
          {best ? bestLabel(run) : VERSION_LABEL[version.status]}
          {version.energy !== null && `. Overall: ${gainLabel(version.energy).toLowerCase()}`}
        </p>
      )}
      {version.explanation && <p className="mt-3 text-ink-2">{version.explanation}</p>}
      {version.reason && <p className="mt-3 text-ink-2">{version.reason}.</p>}
      {inWinner && !best && version.generation > 0 && (
        <p className="mt-3 text-ink-2">{bestLabel(run)} is built on this version.</p>
      )}
      {version.speed && run.base && version.generation > 0 && (
        <div className="mt-5">
          <Compare caption={`Speed of ${version.title}`} before={run.base} after={version.speed} />
        </div>
      )}
      {version.diffUrl && (
        <details className="mt-5">
          <summary className="min-h-11 py-2.5 font-medium underline underline-offset-4">
            All its code changes from the original
          </summary>
          <div className="mt-2">
            <PatchText url={version.diffUrl} />
          </div>
        </details>
      )}
    </Card>
  );
}

function Steps({ runId, live }: { runId: Id<"runs">; live: boolean }) {
  const steps = useQuery(api.evolution.listRunSteps, { runId });
  if (!steps) return <Skeleton className="h-60" />;
  return (
    <>
      <p role="status" className="sr-only">
        {live ? steps[0]?.message : ""}
      </p>
      <ol className="max-h-[32rem] space-y-0.5 overflow-y-auto" tabIndex={0} aria-label="Activity, newest first">
        {steps.map((step) => (
          <li key={step._id} className="grid grid-cols-[auto_1fr] gap-x-3 py-1.5">
            <time
              dateTime={new Date(step.at).toISOString()}
              className="pt-0.5 font-mono text-[0.8125rem] text-ink-3 tabular-nums"
            >
              {clock(step.at)}
            </time>
            <span className={cx("min-w-0 break-words", step.level === "error" && "text-critical")}>
              {step.level !== "info" && (
                <span className="sr-only">{step.level === "error" ? "Error: " : "Note: "}</span>
              )}
              {step.message}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Checks({ run }: { run: Run }) {
  const { guards, proof, tests } = run;
  if (!guards) return null;
  const rows = [
    `${plural(guards.pages, "page")} ${guards.pages === 1 ? "opens" : "open"} and ${guards.pages === 1 ? "looks" : "look"} the same`,
    `${plural(guards.texts, "line")} of text and ${plural(guards.links, "link")} are still there`,
    guards.buttons > 0
      ? `${plural(guards.buttons, "button")} pressed, and each still does its job`
      : "No buttons to press on these pages",
    "No new errors in the browser",
    ...(tests === "pass" ? ["The app’s own tests pass"] : []),
  ];
  const failed = Boolean(proof?.problem);
  return (
    <Card>
      <h2 className="text-heading">What must not change</h2>
      <p className="mt-2 text-ink-2">
        {proof
          ? failed
            ? "The winner failed this check in the final race. Do not use its patch as it is."
            : "Checked again on the winner in the final race."
          : "Every version is held against this. If one thing is off, it is destroyed."}
      </p>
      <ul className="mt-4 space-y-2.5">
        {failed ? (
          <li className="flex gap-2.5 text-critical">
            <X aria-hidden className="mt-1 size-4 shrink-0" /> {proof!.problem}
          </li>
        ) : (
          rows.map((row) => (
            <li key={row} className="flex gap-2.5">
              <Check aria-hidden className="mt-1 size-4 shrink-0 text-steel" /> {row}
            </li>
          ))
        )}
      </ul>
      {tests !== "pass" && tests !== null && (
        <p className="mt-4 flex gap-2.5 text-sm text-ink-2">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {tests === "none"
            ? "The app has no tests of its own, so only the browser checks were used."
            : "The app’s own tests already failed, so only the browser checks were used."}
        </p>
      )}
    </Card>
  );
}

function Winner({ run, versions }: { run: Run; versions: readonly Version[] }) {
  const { proof, patchUrl } = run;
  const best = versions.find((version) => version._id === run.bestId);
  if (run.status !== "done" || !best || !patchUrl) return null;
  const line = ancestry(versions, run.bestId);
  const parts = versions.filter(
    (version) => line.has(version._id) && version.operator !== "cross" && version.operator !== "origin",
  );
  const command = "git apply anneal-winner.patch";
  return (
    <Card className="min-w-0">
      <h2 className="text-heading">What the winner changed</h2>
      <ul className="mt-4 space-y-3">
        {parts.map((version) => (
          <li key={version._id}>
            <span className="font-medium">{version.title}</span>
            {version.explanation && <span className="block text-ink-2">{version.explanation}</span>}
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap gap-2">
        <a
          href={patchUrl}
          download="anneal-winner.patch"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-5 text-[0.9375rem] font-medium text-on-ink hover:bg-ink-hover"
        >
          <Download aria-hidden className="size-4" /> Open the patch
        </a>
        <CopyButton text={command} label="Copy the command" />
      </div>
      <p className="mt-3 text-sm text-ink-2">
        Save it in your repo as anneal-winner.patch and run <code className="font-mono">{command}</code>. It includes
        the changed images.
      </p>
      {proof && (
        <p className="mt-3 text-sm break-all text-ink-3">
          SHA-256 <span className="font-mono">{proof.patchSha256}</span>
        </p>
      )}
      {best.diffUrl && (
        <div className="mt-5">
          <PatchText url={best.diffUrl} />
        </div>
      )}
    </Card>
  );
}

function headline(run: Run, waiting: number): string {
  if (run.status === "queued") return waiting > 1 ? `Number ${waiting} in line` : "Next in line";
  if (run.status === "preparing") return "Measuring how fast it is now";
  if (run.status === "failed") return "This run stopped";
  const { proof, base, bestSpeed } = run;
  if (run.status === "done" && !run.bestId) return "Nothing clearly faster was found";
  if (proof?.problem) return "The winner failed the last check";
  if (proof) return `${seconds(proof.before.lcp)} is now ${seconds(proof.after.lcp)}`;
  if (run.status === "done") return "A better version, not yet proved";
  if (base && bestSpeed) return `${seconds(base.lcp)} is down to ${seconds(bestSpeed.lcp)}`;
  return base ? `${seconds(base.lcp)} to beat` : "Evolving";
}

export default function Evolution({ slug }: { slug: string }) {
  const found = useQuery(api.evolution.getRun, { shareSlug: slug });
  const [picked, setPicked] = useState<string | null>(null);
  useTitle(found ? found.run.name : "Evolution");
  if (found === undefined)
    return (
      <div className="shell mt-6">
        <Loading label="Loading the run" />
        <Skeleton className="h-80" />
      </div>
    );
  if (!found) return <Missing title="This run does not exist">The link may be mistyped.</Missing>;
  const { run, versions, waiting } = found;
  const live = !runIsOver(run);
  const newest = versions.findLast((version) => version.status === "testing") ?? versions.at(-1);
  const shown =
    versions.find((version) => version._id === (picked ?? (live ? newest?._id : run.bestId))) ?? versions[0];
  const line = ancestry(versions, run.bestId);
  const died = versions.filter((version) => version.status === "died").length;
  return (
    <>
      <div className="mx-auto w-[min(96rem,100%-1rem)] sm:w-[min(96rem,100%-2rem)]">
        <HeatPanel heat={heatOf(run)} className="px-6 pt-12 pb-8 sm:px-10 sm:pt-16 sm:pb-10 lg:px-14">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-night-muted">
            {run.repoUrl ? (
              <a
                href={run.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 underline underline-offset-4"
              >
                {run.name} <ExternalLink aria-hidden className="size-4" />
              </a>
            ) : (
              <span>{run.name}</span>
            )}
            <span>
              {RUN_LABEL[run.status]}
              {run.status === "evolving" && `, generation ${run.generation} of ${run.generations}`}
            </span>
          </p>
          <h1 className="mt-3 max-w-4xl text-hero">{headline(run, waiting)}</h1>
          <p className="mt-5 max-w-2xl text-lg text-night-muted">
            {run.error ??
              (run.status === "queued"
                ? "One app evolves at a time. This page updates by itself."
                : `Time until the main content shows on a first visit with a slow phone and a slow connection${run.guards && run.guards.pages > 1 ? `, averaged over ${run.guards.pages} pages` : ""}.`)}
          </p>
          <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
            {[
              ["Versions made", String(Math.max(0, versions.length - 1))],
              ["Broke and destroyed", String(died)],
              ...(run.proof
                ? [
                    ["Page loads in the final race", String(run.proof.loads)],
                    ["Head to head", `Won ${run.proof.won} of ${run.proof.of}`],
                  ]
                : []),
              ...(run.finishedAt ? [["Took", duration(run.finishedAt - run.startedAt)]] : []),
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-night-muted">{label}</dt>
                <dd className="font-display text-2xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </HeatPanel>
      </div>

      <div className="shell mt-6 flex flex-wrap items-center gap-2">
        <CopyButton text={location.href} label="Copy link to this run" />
        {!live && (
          <LinkButton href="/">
            <Link2 aria-hidden className="size-4" /> Evolve another app
          </LinkButton>
        )}
      </div>

      {versions.length > 0 && shown && (
        <section aria-labelledby="tree" className="shell mt-10">
          <h2 id="tree" className="text-title">
            Family tree
          </h2>
          <p className="mt-2 max-w-prose text-ink-2">
            Each row is a generation and each column a machine. Early on it is hot, so slower versions may live. It
            cools down until only real gains count. Press a version to see what it did.
          </p>
          <div className="mt-6 grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="on-night min-w-0 rounded-lg bg-night px-2 py-5 text-night-ink sm:px-6">
              <FamilyTree run={run} versions={versions} selected={shown._id} onSelect={setPicked} />
              <div className="mt-4 px-3">
                <TreeLegend />
              </div>
            </div>
            <div className="lg:sticky lg:top-20">
              <Details version={shown} run={run} inWinner={line.has(shown._id)} />
            </div>
          </div>
        </section>
      )}

      {run.proof && (
        <section aria-labelledby="race" className="shell mt-16">
          <h2 id="race" className="text-title">
            The final race
          </h2>
          <p className="mt-2 max-w-prose text-ink-2">
            The original and the winner ran in turns on a new machine. These are the first two loads, recorded there.
          </p>
          <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
            <Card>
              {run.filmBeforeUrl && run.filmAfterUrl && (
                <Race
                  beforeUrl={run.filmBeforeUrl}
                  afterUrl={run.filmAfterUrl}
                  before={run.proof.pages[0]!.before.lcp}
                  after={run.proof.pages[0]!.after.lcp}
                />
              )}
            </Card>
            <div className="grid gap-4">
              {run.proof.pages.map((page) => (
                <Card key={page.path}>
                  <h3 className="mb-3 font-mono font-medium break-all">{page.path}</h3>
                  <Compare caption={`Speed of ${page.path}`} before={page.before} after={page.after} />
                </Card>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="shell mt-16 grid items-start gap-4 lg:grid-cols-2">
        <Winner run={run} versions={versions} />
        <Checks run={run} />
        <Card className="min-w-0 lg:col-span-2">
          <h2 className="mb-4 text-heading">Activity</h2>
          <Steps runId={run._id} live={live} />
        </Card>
      </section>
    </>
  );
}
