import { useQuery } from "convex/react";
import { ClipboardCheck, GitPullRequestClosed, Hourglass, MousePointerClick, ShieldCheck } from "lucide-react";
import { Link } from "wouter";
import { api } from "@convex/_generated/api";
import { AuditForm } from "@/components/audit-form";
import { IconTile } from "@/components/category-icon";
import { HeatPanel } from "@/components/heat-panel";
import { SiteCard } from "@/components/site-card";
import { Card, SeverityTag } from "@/components/ui";
import { clientId } from "@/lib/client";
import { OUTCOME_LABEL } from "@/lib/format";
import { useTitle } from "@/lib/use-title";

const EXAMPLE_BUTTONS = [
  ["Open menu", "works"],
  ["Save draft", "held"],
  ["Upgrade", "dead"],
  ["Export", "breaks"],
] as const;

/** What the security check looks for, in the owner's words. */
const GIVEN_AWAY = [
  ["Secret keys", "A Stripe, OpenAI or database key inside a file every visitor downloads."],
  ["Private data", "People's phone numbers, addresses or password hashes in an answer sent before anyone signs in."],
  ["Open files", "An .env file or git folder that opens in any browser."],
  ["Open access", "An admin page with no sign-in, or an API any website may read as your visitor."],
] as const;

const PROMISES = [
  {
    icon: MousePointerClick,
    title: "Presses, never saves",
    text: "Anneal presses buttons only on a site you proved is yours, or on its own copy of your repo. It submits no forms and stops every request that would save or send.",
  },
  {
    icon: Hourglass,
    title: "One page a second",
    text: "It opens 40 pages at most and skips whatever your robots.txt rules out.",
  },
  {
    icon: GitPullRequestClosed,
    title: "Never pushes",
    text: "Your repo is cloned into a sandbox that is deleted afterwards. You get a patch file, and you decide.",
  },
];

function RecentSites() {
  const sites = useQuery(api.sites.listSites, { clientId: clientId() });
  if (!sites?.length) return null;
  return (
    <section aria-labelledby="recent" className="shell mt-16 animate-rise">
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 id="recent" className="text-title">
          My sites
        </h2>
        <Link
          href="/sites"
          className="inline-flex min-h-11 items-center text-[0.9375rem] font-medium underline underline-offset-4"
        >
          See all
        </Link>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sites.slice(0, 3).map((site) => (
          <li key={site._id}>
            <SiteCard site={site} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Home() {
  useTitle("Health check");
  return (
    <>
      <div className="mx-auto w-[min(96rem,100%-1rem)] sm:w-[min(96rem,100%-2rem)]">
        <HeatPanel
          heat={1}
          className="grid items-end gap-10 px-4 pt-14 pb-4 sm:px-10 sm:pt-20 sm:pb-10 lg:min-h-[min(44rem,82svh)] lg:grid-cols-[1.35fr_1fr] lg:px-14 lg:pb-14"
        >
          <div className="max-w-3xl px-2 sm:px-0">
            <h1 className="text-hero">
              <span className="block">Your AI says it’s done.</span>{" "}
              <span className="block">Anneal presses every button to check.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-night-muted">
              Anneal opens your web app in a real browser. It finds the buttons that do nothing and the pages that
              break, and proves each one with a test you can run.
            </p>
          </div>
          <AuditForm />
        </HeatPanel>
      </div>

      <RecentSites />

      <section aria-labelledby="how" className="shell mt-20 sm:mt-28">
        <h2 id="how" className="max-w-2xl text-title">
          How it works
        </h2>
        <p className="mt-3 text-ink-2">The cards show an example audit.</p>
        <ol className="mt-8 grid gap-4 lg:grid-cols-3">
          <li>
            <Card className="flex h-full flex-col gap-6">
              <div>
                <h3 className="text-heading">It presses every button</h3>
                <p className="mt-2 text-ink-2">
                  A real browser opens your pages and presses what a visitor could. A button that does nothing throws no
                  error, so you would hear about it from a visitor. This finds it first.
                </p>
              </div>
              <ul className="mt-auto divide-y divide-line rounded-md bg-bg px-4 py-1">
                {EXAMPLE_BUTTONS.map(([label, outcome]) => (
                  <li key={label} className="flex justify-between gap-4 py-2.5 text-[0.9375rem]">
                    <span className="font-medium">{label}</span>
                    <span className={outcome === "works" || outcome === "held" ? "text-steel" : "text-high"}>
                      {OUTCOME_LABEL[outcome]}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </li>
          <li>
            <Card className="flex h-full flex-col gap-6">
              <div>
                <h3 className="text-heading">It proves each problem</h3>
                <p className="mt-2 text-ink-2">
                  Every finding has steps, a screenshot and a Playwright test that fails while the bug exists.
                </p>
              </div>
              <div className="mt-auto space-y-3 rounded-md bg-bg p-4">
                <SeverityTag severity="high" />
                <p className="font-medium">"Upgrade" does nothing when pressed</p>
                <p className="font-mono text-[0.8125rem] text-ink-2">
                  <span className="text-critical">1 failed</span>
                  <br />
                  /pricing answers when "Upgrade" is pressed
                </p>
              </div>
            </Card>
          </li>
          <li>
            <Card className="flex h-full flex-col gap-6">
              <div>
                <h3 className="text-heading">It tests the fix first</h3>
                <p className="mt-2 text-ink-2">
                  With Heal, a patch counts as verified once that test passes and your own tests still do.
                </p>
              </div>
              <div className="mt-auto space-y-3 rounded-md bg-bg p-4">
                <p className="flex items-center gap-2 text-sm font-medium text-steel">
                  <ShieldCheck aria-hidden className="size-4" /> Fix verified
                </p>
                <p className="font-mono text-[0.8125rem] leading-6">
                  <span className="block border-l-2 border-high-fill bg-del px-3">
                    - &lt;Button&gt;Upgrade&lt;/Button&gt;
                  </span>
                  <span className="block border-l-2 border-steel-fill bg-add px-3">
                    + &lt;Button onClick=&#123;upgrade&#125;&gt;Upgrade&lt;/Button&gt;
                  </span>
                </p>
              </div>
            </Card>
          </li>
        </ol>
      </section>

      <section aria-labelledby="given-away" className="shell mt-20 grid gap-10 sm:mt-28 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <h2 id="given-away" className="text-title">
            It checks for leaked keys and private data
          </h2>
          <p className="mt-4 max-w-prose text-ink-2">
            Runs once you prove the site is yours. It only reads, it never attacks, and the results stay out of links
            you share.
          </p>
        </div>
        <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {GIVEN_AWAY.map(([title, text]) => (
            <div key={title} className="border-t-2 border-ink pt-4">
              <dt className="text-heading">{title}</dt>
              <dd className="mt-2 text-ink-2">{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="careful" className="shell mt-20 grid gap-10 sm:mt-28 lg:grid-cols-[1fr_1.6fr]">
        <h2 id="careful" className="text-title">
          Safe to point at a live site
        </h2>
        <ul className="grid gap-8 sm:grid-cols-3">
          {PROMISES.map(({ icon, title, text }) => (
            <li key={title}>
              <IconTile icon={icon} />
              <h3 className="mt-4 text-heading">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="shell mt-24 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-6 text-sm text-ink-2">
        <p className="inline-flex items-center gap-2">
          <ClipboardCheck aria-hidden className="size-4" /> Only audit sites you own or have permission to test.
        </p>
      </footer>
    </>
  );
}
