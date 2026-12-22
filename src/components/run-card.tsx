import { ArrowUpRight } from "lucide-react";
import { Link } from "wouter";
import { RUN_LABEL, seconds, type Run } from "@/lib/evolve";
import { timeAgo } from "@/lib/format";

export function RunCard({ run }: { run: Run }) {
  const { proof, base } = run;
  return (
    <Link
      href={`/e/${run.shareSlug}`}
      className="group flex h-full flex-col gap-6 rounded-lg border border-line bg-card p-5 shadow-1 transition duration-300 ease-out hover:-translate-y-0.5 hover:border-line-2 hover:shadow-2"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate font-display text-lg font-semibold tracking-tight">{run.name}</span>
          <span className="block text-sm text-ink-2">
            {RUN_LABEL[run.status]}, started {timeAgo(run.startedAt)}
          </span>
        </span>
        <ArrowUpRight
          aria-hidden
          className="size-5 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
        />
      </span>
      <span className="mt-auto font-display text-2xl font-semibold tracking-tight tabular-nums">
        {proof
          ? `${seconds(proof.before.lcp)} to ${seconds(proof.after.lcp)}`
          : run.status === "done"
            ? "No proved winner"
            : base
              ? `${seconds(base.lcp)} at the start`
              : "Not measured yet"}
      </span>
    </Link>
  );
}
