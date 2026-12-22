import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowLeft, ArrowRight, Download, ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Missing } from "@/components/boundary";
import { CategoryIcon } from "@/components/category-icon";
import { clientId } from "@/lib/client";
import { HealBadge } from "@/components/heal-badge";
import {
  Button,
  Card,
  CopyButton,
  cx,
  Diff,
  LinkButton,
  Loading,
  PlainCode,
  SeverityTag,
  Skeleton,
} from "@/components/ui";
import { download } from "@/lib/download";
import { CATEGORY_LABEL } from "@/lib/format";
import { useTitle } from "@/lib/use-title";

type Detail = NonNullable<FunctionReturnType<typeof api.audits.getFinding>>;

function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-heading">{title}</h2>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </Card>
  );
}

function TestActions({ text, name }: { text: string; name: string }) {
  return (
    <>
      <CopyButton text={text} label="Copy test" />
      <Button onClick={() => download(name, text)}>
        <Download aria-hidden className="size-4" /> Download
      </Button>
    </>
  );
}

function Fix({ finding }: { finding: Detail }) {
  if (!finding.healStatus) return null;
  const verified = finding.healStatus === "verified";
  return (
    <Card className={cx(verified && "border-steel-fill")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex flex-wrap items-center gap-3 text-heading">
          Fix <HealBadge status={finding.healStatus} />
        </h2>
        {finding.patchDiff && (
          <Button
            variant="primary"
            onClick={() => download(`anneal-${finding.findingKey}.patch`, finding.patchDiff!, "text/x-patch")}
          >
            <Download aria-hidden className="size-4" /> {verified ? "Download patch" : "Download unverified patch"}
          </Button>
        )}
      </div>
      {finding.healNote && <p className="mt-3 max-w-prose text-ink-2">{finding.healNote}</p>}
      {finding.patchDiff && (
        <div className="mt-5 space-y-5">
          {finding.patchExplanation && <p className="max-w-prose">{finding.patchExplanation}</p>}
          <Diff text={finding.patchDiff} />
          <p className="text-sm text-ink-2">
            Apply it from the root of your repo with{" "}
            <code className="font-mono text-ink">git apply anneal-{finding.findingKey}.patch</code>
          </p>
          {finding.regressionTest && (
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg">Regression test</h3>
                <div className="flex flex-wrap gap-2">
                  <TestActions text={finding.regressionTest} name="regression.spec.js" />
                </div>
              </div>
              <PlainCode label="Regression test" text={finding.regressionTest.trim()} />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Siblings({ auditId, findingId, slug }: { auditId: Id<"audits">; findingId: string; slug: string }) {
  const findings = useQuery(api.audits.listFindings, { auditId, clientId: clientId() });
  const index = findings?.findIndex((finding) => finding._id === findingId) ?? -1;
  if (!findings || index < 0 || findings.length < 2) return null;
  const [previous, next] = [findings[index - 1], findings[index + 1]];
  return (
    <nav aria-label="Other findings" className="flex items-center justify-between gap-3">
      {previous ? (
        <LinkButton href={`/a/${slug}/f/${previous._id}`}>
          <ArrowLeft aria-hidden className="size-4" /> Previous
        </LinkButton>
      ) : (
        <span />
      )}
      <p className="text-sm text-ink-2 tabular-nums">
        {index + 1} of {findings.length}
      </p>
      {next ? (
        <LinkButton href={`/a/${slug}/f/${next._id}`}>
          Next <ArrowRight aria-hidden className="size-4" />
        </LinkButton>
      ) : (
        <span />
      )}
    </nav>
  );
}

export default function Finding({ slug, findingId }: { slug: string; findingId: string }) {
  const finding = useQuery(api.audits.getFinding, {
    findingId: findingId as Id<"findings">,
    clientId: clientId(),
  });
  useTitle(finding?.summary ?? "Finding");
  if (finding === undefined) {
    return (
      <div className="shell space-y-4 pt-8">
        <Loading label="Loading the finding" />
        <Skeleton className="h-28" />
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (finding === null)
    return (
      <Missing title="This finding does not exist">
        The link may be incomplete, or only the site's owner can see it. Open the audit and pick the finding from its
        list.
      </Missing>
    );
  const { evidence } = finding;
  return (
    <div className="shell pt-4 sm:pt-8">
      <Link
        href={`/a/${slug}`}
        className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-medium text-ink-2 hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-4" /> All findings
      </Link>
      <header className="mt-3 flex gap-4">
        <CategoryIcon category={finding.category} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
            <SeverityTag severity={finding.severity} />
            {CATEGORY_LABEL[finding.category]}
            <span>{finding.occurrences > 1 ? `Seen ${finding.occurrences} times` : "Seen once"}</span>
            {finding.category === "security" && <span>Only you can see this</span>}
          </p>
          <h1 className="mt-2 text-[clamp(1.5rem,1.2rem+1.3vw,2.25rem)] leading-tight break-words">
            {finding.summary}
          </h1>
        </div>
      </header>

      <div className="mt-8 grid gap-4 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div className="min-w-0 space-y-4">
          <Fix finding={finding} />
          <Section title="Repro test" actions={<TestActions text={finding.reproTest} name="repro.spec.js" />}>
            <p className="mb-4 max-w-prose text-ink-2">
              Fails while the bug exists and passes once it is gone. Run it with Playwright.
            </p>
            <PlainCode label="Repro test" text={finding.reproTest.trim()} />
          </Section>
          {finding.stackTrace && (
            <Section title="Stack trace" actions={<CopyButton text={finding.stackTrace} label="Copy trace" />}>
              {finding.stackSource === "sentry" && (
                <p className="mb-4 text-ink-2">From your own Sentry project, so it comes from a real visitor.</p>
              )}
              <PlainCode label="Stack trace" text={finding.stackTrace} />
            </Section>
          )}
          {evidence.consoleLines.length > 0 && (
            <Section title="Browser console">
              <PlainCode label="Browser console" text={evidence.consoleLines.join("\n")} />
            </Section>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <Section title="How to see it">
            <ol className="space-y-3">
              {evidence.steps.map((step, index) => (
                <li key={index} className="flex gap-3">
                  <span
                    aria-hidden
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-ink font-mono text-xs text-on-ink"
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>
          </Section>
          {finding.screenshotUrl && (
            <Section title="Screenshot">
              <a
                href={finding.screenshotUrl}
                target="_blank"
                rel="noreferrer"
                className="block overflow-hidden rounded-md border border-line"
              >
                <img
                  src={finding.screenshotUrl}
                  alt={`Screenshot of ${finding.pageUrl} during the audit. Opens at full size.`}
                  width={1280}
                  height={800}
                  loading="lazy"
                  className="aspect-[16/10] h-auto w-full object-cover object-top"
                />
              </a>
            </Section>
          )}
          {evidence.request && (
            <Section title="Request">
              <dl className="space-y-3">
                <div>
                  <dt className="text-sm text-ink-2">Asked for</dt>
                  <dd className="font-mono text-[0.8125rem] break-all">
                    {evidence.request.method} {evidence.request.url}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-ink-2">Answer</dt>
                  <dd className="font-mono text-[0.8125rem]">
                    {evidence.response?.status ?? evidence.response?.failure ?? "None"}
                  </dd>
                </div>
              </dl>
            </Section>
          )}
          {finding.sentryPermalink && (
            <LinkButton href={finding.sentryPermalink} className="w-full">
              Open in Sentry <ExternalLink aria-hidden className="size-4" />
            </LinkButton>
          )}
        </div>
      </div>
      <div className="mt-8">
        <Siblings auditId={finding.auditId} findingId={finding._id} slug={slug} />
      </div>
    </div>
  );
}
