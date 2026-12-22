import { ArrowUpRight } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { Link } from "wouter";
import type { api } from "@convex/_generated/api";
import { hostOf, scoreLabel } from "@/lib/format";
import { cx } from "./ui";

export type PublicSite = NonNullable<FunctionReturnType<typeof api.sites.getSite>>;

export const scoreFill = (score: number): string =>
  score >= 80 ? "bg-steel-fill" : score >= 50 ? "bg-medium-fill" : "bg-critical-fill";

export function SiteCard({ site }: { site: PublicSite }) {
  const score = site.lastScore;
  return (
    <Link
      href={`/s/${site._id}`}
      className="group flex h-full flex-col gap-6 rounded-lg border border-line bg-card p-5 shadow-1 transition duration-300 ease-out hover:-translate-y-0.5 hover:border-line-2 hover:shadow-2"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate font-display text-lg font-semibold tracking-tight">{hostOf(site.url)}</span>
          <span className="block text-sm text-ink-2">
            {site.recheckSchedule === "daily" ? "Checked every day" : "Checked when you ask"}
            {site.repoUrl ? ", repo linked" : ""}
          </span>
        </span>
        <ArrowUpRight
          aria-hidden
          className="size-5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
        />
      </span>
      <span className="mt-auto block">
        <span className="flex items-baseline gap-2">
          <span className="font-display text-4xl font-semibold tracking-tight tabular-nums">{score ?? "--"}</span>
          <span className="text-sm text-ink-2">{score === null ? "No finished audit yet" : scoreLabel(score)}</span>
        </span>
        <span aria-hidden className="mt-3 block h-1.5 overflow-hidden rounded-full bg-bg-2">
          <span
            className={cx("block h-full rounded-full", score !== null && scoreFill(score))}
            style={{ width: `${score ?? 0}%` }}
          />
        </span>
      </span>
    </Link>
  );
}
