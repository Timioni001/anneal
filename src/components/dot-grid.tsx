import type { ProbeStatus } from "@shared/types";
import { cx } from "./ui";

export interface Dot {
  id: string;
  path: string;
  status: ProbeStatus;
  problems: number;
}
const LOOK: Record<ProbeStatus, string> = {
  pending: "bg-line-2",
  ok: "bg-ink",
  problem: "bg-high-fill",
  skipped: "border-2 border-line-2",
};
const WORD: Record<ProbeStatus, string> = {
  pending: "waiting",
  ok: "healthy",
  problem: "has problems",
  skipped: "skipped",
};

/** One dot per page. It fills in as the browser works through the site. */
export function DotGrid({ dots, current }: { dots: readonly Dot[]; current?: string }) {
  const count = (status: ProbeStatus) => dots.filter((dot) => dot.status === status).length;
  const legend = (["ok", "problem", "skipped", "pending"] as const).filter((status) => count(status) > 0);
  return (
    <div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(1.125rem,1fr))] gap-2" aria-label="Pages">
        {dots.map((dot) => (
          <li
            key={dot.id}
            title={`${dot.path}: ${WORD[dot.status]}`}
            className={cx(
              "size-4 rounded-full transition-colors duration-500",
              LOOK[dot.status],
              dot.id === current && "animate-pulse-soft bg-ink",
            )}
          >
            <span className="sr-only">
              {dot.path}: {WORD[dot.status]}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2" aria-hidden>
        {legend.map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <span className={cx("size-2.5 rounded-full", LOOK[status])} />
            {count(status)} {status === "problem" ? "with problems" : WORD[status]}
          </span>
        ))}
      </p>
    </div>
  );
}
