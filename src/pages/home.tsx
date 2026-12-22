import { useQuery } from "convex/react";
import { ArrowRight, GitPullRequestClosed, Repeat2, ServerCog, Wallet } from "lucide-react";
import { Link } from "wouter";
import { api } from "@convex/_generated/api";
import { IconTile } from "@/components/category-icon";
import { EvolveForm } from "@/components/evolve-form";
import { HeatPanel } from "@/components/heat-panel";
import { RunCard } from "@/components/run-card";
import { Card } from "@/components/ui";
import { clientId } from "@/lib/client";
import { seconds, size } from "@/lib/evolve";
import { useTitle } from "@/lib/use-title";

const STEPS = [
  {
    title: "Copies and measures",
    text: "Three cloud machines each get a copy of your app. A real browser opens it as a slow phone would, presses the buttons and writes down what it saw and how long it took.",
  },
  {
    title: "Changes and tests",
    text: "Each machine changes the code: smaller images, later scripts, or new code written by Claude. If a word, a link or a button goes wrong, that version is destroyed.",
  },
  {
    title: "Cools down",
    text: "At first a slower version may live, because a better one can come from it. The rule gets stricter every generation, and machines combine their best changes.",
  },
  {
    title: "Proves the winner",
    text: "The winner races the original in turns on a machine neither has run on. You get the times and a patch.",
  },
];

const LIMITS = [
  {
    icon: GitPullRequestClosed,
    title: "Never touches your repo",
    text: "It has no way to push. You read the patch and decide.",
  },
  {
    icon: ServerCog,
    title: "Needs an app that runs alone",
    text: "It works for apps that build and start without secret settings or a database of their own.",
  },
  {
    icon: Repeat2,
    title: "Checks what it can see",
    text: "It compares up to three pages and twelve buttons on each. Read the patch before you ship it.",
  },
  {
    icon: Wallet,
    title: "Speed only, for now",
    text: "It evolves an app to load faster. Other goals would need other judges.",
  },
];

function Example() {
  const run = useQuery(api.evolution.exampleRun);
  if (!run?.proof) return null;
  const { before, after } = run.proof;
  const rows = [
    ["Main content shows", seconds(before.lcp), seconds(after.lcp)],
    ["First paint", seconds(before.fcp), seconds(after.fcp)],
    ["Download", size(before.bytes), size(after.bytes)],
  ];
  return (
    <section aria-labelledby="example" className="shell mt-20 grid items-center gap-8 sm:mt-28 lg:grid-cols-2">
      <div>
        <h2 id="example" className="text-title">
          What it did to the example shop
        </h2>
        <p className="mt-4 max-w-prose text-ink-2">
          The shop was made slow on purpose, the way real ones get slow: photos straight from a camera, scripts that
          hold up the page and a sort that does too much. These are the averages of the last proved run.
        </p>
        <Link
          href={`/e/${run.shareSlug}`}
          className="mt-4 inline-flex min-h-11 items-center gap-2 font-medium underline underline-offset-4"
        >
          See its family tree <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
      <Card>
        <table className="w-full text-left">
          <thead className="text-sm text-ink-2">
            <tr>
              <th className="pb-3 font-medium">On a slow phone</th>
              <th className="pb-3 text-right font-medium">Before</th>
              <th className="pb-3 text-right font-medium">After</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(([label, old, now]) => (
              <tr key={label}>
                <th className="py-3 font-medium">{label}</th>
                <td className="py-3 text-right font-mono text-ink-2 tabular-nums">{old}</td>
                <td className="py-3 text-right font-mono text-steel tabular-nums">{now}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}

function MyRuns() {
  const runs = useQuery(api.evolution.listRuns, { clientId: clientId() });
  if (!runs?.length) return null;
  return (
    <section aria-labelledby="mine" className="shell mt-16 animate-rise">
      <h2 id="mine" className="mb-5 text-title">
        My runs
      </h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {runs.slice(0, 3).map((run) => (
          <li key={run._id}>
            <RunCard run={run} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Home() {
  useTitle("Anneal");
  return (
    <>
      <div className="mx-auto w-[min(96rem,100%-1rem)] sm:w-[min(96rem,100%-2rem)]">
        <HeatPanel
          heat={1}
          className="grid items-end gap-10 px-4 pt-14 pb-4 sm:px-10 sm:pt-20 sm:pb-10 lg:min-h-[min(44rem,82svh)] lg:grid-cols-[1.35fr_1fr] lg:px-14 lg:pb-14"
        >
          <div className="max-w-3xl px-2 sm:px-0">
            <h1 className="text-hero">Your app rewrites itself until it loads faster.</h1>
            <p className="mt-6 max-w-xl text-lg text-night-muted">
              Paste a repo. Anneal breeds new versions of your app, opens each one in a real browser, destroys the ones
              that break and hands you the fastest one that still does everything the same.
            </p>
          </div>
          <EvolveForm />
        </HeatPanel>
      </div>

      <MyRuns />
      <Example />

      <section aria-labelledby="how" className="shell mt-20 sm:mt-28">
        <h2 id="how" className="text-title">
          How it works
        </h2>
        <ol className="mt-8 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ title, text }, index) => (
            <li key={title} className="border-t-2 border-ink pt-4">
              <span className="font-mono text-sm text-ink-3">{index + 1}</span>
              <h3 className="mt-1 text-heading">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="limits" className="shell mt-20 grid gap-10 sm:mt-28 lg:grid-cols-[1fr_1.6fr]">
        <h2 id="limits" className="text-title">
          Where it stops
        </h2>
        <ul className="grid gap-8 sm:grid-cols-2">
          {LIMITS.map(({ icon, title, text }) => (
            <li key={title}>
              <IconTile icon={icon} />
              <h3 className="mt-4 text-heading">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="shell mt-24 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-6 text-ink-2">
        <p>
          Already online?{" "}
          <Link href="/check" className="font-medium text-ink underline underline-offset-4">
            Check a live site for broken buttons
          </Link>
        </p>
      </footer>
    </>
  );
}
