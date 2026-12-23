import { useQuery } from "convex/react";
import {
  BadgeCheck,
  Cookie,
  Database,
  DoorOpen,
  FileWarning,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Link } from "wouter";
import { api } from "@convex/_generated/api";
import { AuditForm } from "@/components/audit-form";
import { IconTile } from "@/components/category-icon";
import { HeatPanel } from "@/components/heat-panel";
import { SiteCard } from "@/components/site-card";
import { Card, LinkButton } from "@/components/ui";
import { clientId } from "@/lib/client";
import { useTitle } from "@/lib/use-title";

const STEPS = [
  {
    title: "Reads what your app hands out",
    text: "Prove the site is yours and Anneal reads what its pages and APIs send to a visitor who is not signed in. It asks for a few more addresses, such as /.env and /admin. It guesses no password.",
  },
  {
    title: "Reports what it saw",
    text: "A finding needs an answer from your site that shows the problem, such as a key inside a script or an admin page that opened. Fixed rules decide, not a model.",
  },
  {
    title: "Seals the proof",
    text: "Each security finding becomes a Proof Capsule: what was found, with secrets masked, and the steps to see it again, signed with ML-DSA-65.",
  },
];

/** What the security check looks for, in the owner's words. */
const FINDINGS = [
  {
    icon: KeyRound,
    title: "Secret keys",
    text: "A Stripe, OpenAI or database key inside a file every visitor downloads.",
  },
  {
    icon: Database,
    title: "Private data",
    text: "People's phone numbers, addresses or password hashes in an answer sent before anyone signs in.",
  },
  { icon: Cookie, title: "Readable cookies", text: "A sign-in cookie any script on the page can read." },
  { icon: FileWarning, title: "Open files", text: "An .env file or a git folder that opens in any browser." },
  { icon: DoorOpen, title: "Open admin", text: "An admin page that loads without signing in." },
  { icon: Globe, title: "Open access", text: "An API any other website can read as your signed-in visitor." },
];

const PROMISES = [
  {
    icon: ShieldCheck,
    title: "Only sites you prove are yours",
    text: "The security check waits until you publish a meta tag or a file on the site. Before that, an audit only looks for broken pages.",
  },
  {
    icon: Lock,
    title: "Reads, never writes",
    text: "It submits no forms and stops every request that would save or send. It obeys your robots.txt.",
  },
  {
    icon: EyeOff,
    title: "Private to you",
    text: "Security findings stay out of the audit links you share. A capsule can be read only by people you give its link or file to.",
  },
];

function MySites() {
  const sites = useQuery(api.sites.listSites, { clientId: clientId() });
  if (!sites?.length) return null;
  return (
    <section aria-labelledby="mine" className="shell mt-16 animate-rise">
      <div className="mb-5 flex items-center justify-between gap-4">
        <h2 id="mine" className="text-title">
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
  useTitle("Anneal");
  return (
    <>
      <div className="mx-auto w-[min(96rem,100%-1rem)] sm:w-[min(96rem,100%-2rem)]">
        <HeatPanel
          heat={1}
          className="grid items-end gap-10 px-4 pt-14 pb-4 sm:px-10 sm:pt-20 sm:pb-10 lg:min-h-[min(44rem,82svh)] lg:grid-cols-[1.35fr_1fr] lg:px-14 lg:pb-14"
        >
          <div className="max-w-3xl px-2 sm:px-0">
            <h1 className="text-hero">A security audit you can check yourself.</h1>
            <p className="mt-6 max-w-xl text-lg text-night-muted">
              Anneal opens your web app and looks for what it gives away: leaked keys, private data, open admin pages.
              Every security finding is sealed with a post-quantum signature, so whoever you hand it to can check that
              it came from Anneal and has not been changed.
            </p>
          </div>
          <AuditForm />
        </HeatPanel>
      </div>

      <MySites />

      <section aria-labelledby="how" className="shell mt-20 sm:mt-28">
        <h2 id="how" className="text-title">
          How it works
        </h2>
        <ol className="mt-8 grid gap-x-8 gap-y-10 sm:grid-cols-3">
          {STEPS.map(({ title, text }, index) => (
            <li key={title} className="border-t-2 border-ink pt-4">
              <span className="font-mono text-sm text-ink-3">{index + 1}</span>
              <h3 className="mt-1 text-heading">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="proof" className="shell mt-20 sm:mt-28">
        <Card className="grid gap-8 overflow-hidden p-8 sm:p-10 lg:grid-cols-[1.4fr_1fr] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-2 text-sm font-medium text-steel">
              <BadgeCheck aria-hidden className="size-4" /> The Proof Capsule
            </p>
            <h2 id="proof" className="mt-3 text-title">
              Hand over proof, not a screenshot
            </h2>
            <p className="mt-4 max-w-prose text-ink-2">
              A capsule is a small file you can send to a client, a developer or an auditor. They paste it on the verify
              page and their own browser checks that Anneal signed it and that nothing changed since. They need no
              account, and your site is not touched again.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <LinkButton href="/verify" variant="primary">
                Open the verifier
              </LinkButton>
            </div>
          </div>
          <figure>
            <div className="rounded-md border border-steel bg-add p-5">
              <p className="flex items-center gap-2 font-medium text-steel">
                <ShieldCheck aria-hidden className="size-5" /> Verified
              </p>
              <p className="mt-3 font-medium">/assets/app.js sends every visitor a Stripe secret key</p>
              <p className="mt-2 text-[0.9375rem] text-ink-2">Anneal issued this and nothing changed.</p>
            </div>
            <figcaption className="mt-2 text-sm text-ink-2">An example result</figcaption>
          </figure>
        </Card>
      </section>

      <section aria-labelledby="finds" className="shell mt-20 grid gap-10 sm:mt-28 lg:grid-cols-[1fr_1.6fr]">
        <div>
          <h2 id="finds" className="text-title">
            What it looks for
          </h2>
          <p className="mt-4 max-w-prose text-ink-2">
            The security check covers these six. It does not test sign-in, or whether one user can open another's data.
          </p>
        </div>
        <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {FINDINGS.map(({ icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <IconTile icon={icon} />
              <div>
                <h3 className="text-heading">{title}</h3>
                <p className="mt-1 text-ink-2">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="safe" className="shell mt-20 sm:mt-28">
        <h2 id="safe" className="max-w-2xl text-title">
          Safe to point at your own site
        </h2>
        <ul className="mt-10 grid gap-8 sm:grid-cols-3">
          {PROMISES.map(({ icon, title, text }) => (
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
          Also here:{" "}
          <Link href="/check" className="font-medium text-ink underline underline-offset-4">
            find broken buttons
          </Link>{" "}
          or{" "}
          <Link href="/evolve" className="font-medium text-ink underline underline-offset-4">
            make an app faster
          </Link>
        </p>
      </footer>
    </>
  );
}
