import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { cx } from "./ui";
import type { ScorePoint } from "./score-history";

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** A month of audits. A filled day was checked, and opens that day's last audit. */
export function Calendar({ points }: { points: readonly ScorePoint[] }) {
  const today = new Date();
  const [offset, setOffset] = useState(0);
  const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const byDay = new Map(points.map((point) => [dayKey(new Date(point.at)), point]));
  const oldest = points[0] ? new Date(points[0].at) : today;
  const checked = Array.from({ length: days }, (_, i) =>
    byDay.has(dayKey(new Date(first.getFullYear(), first.getMonth(), i + 1))),
  ).filter(Boolean).length;
  const month = first.toLocaleDateString("en", { month: "long", year: "numeric" });
  const arrow =
    "grid size-11 place-items-center rounded-full border border-line-2 hover:border-ink disabled:opacity-40";
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p aria-live="polite">
          <span className="block font-medium">{month}</span>
          <span className="block text-sm text-ink-2">
            {checked === 1 ? "Checked on 1 day" : `Checked on ${checked} days`}
          </span>
        </p>
        <span className="flex gap-1.5">
          <button
            type="button"
            aria-label="Previous month"
            className={arrow}
            disabled={first <= oldest}
            onClick={() => setOffset(offset - 1)}
          >
            <ChevronLeft aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            className={arrow}
            disabled={offset >= 0}
            onClick={() => setOffset(offset + 1)}
          >
            <ChevronRight aria-hidden className="size-4" />
          </button>
        </span>
      </div>
      <div aria-hidden className="mt-4 grid grid-cols-7 gap-1.5 text-center font-mono text-xs text-ink-3">
        {["M", "T", "W", "T", "F", "S", "S"].map((day, i) => (
          <span key={i}>{day}</span>
        ))}
      </div>
      <ol className="mt-2 grid grid-cols-7 gap-1.5 text-center text-sm tabular-nums">
        {Array.from({ length: days }, (_, i) => {
          const date = new Date(first.getFullYear(), first.getMonth(), i + 1);
          const point = byDay.get(dayKey(date));
          const isToday = dayKey(date) === dayKey(today);
          return (
            <li key={i} style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}>
              {point ? (
                <Link
                  href={`/a/${point.slug}`}
                  aria-label={`${date.toLocaleDateString("en", { dateStyle: "long" })}, score ${point.score}`}
                  title={`Score ${point.score}`}
                  className={cx(
                    "grid aspect-square place-items-center rounded-sm bg-ink font-medium text-on-ink hover:bg-ink-hover",
                    isToday && "ring-2 ring-ink ring-offset-2 ring-offset-card",
                  )}
                >
                  {i + 1}
                </Link>
              ) : (
                <span
                  className={cx(
                    "grid aspect-square place-items-center rounded-sm bg-bg-2 text-ink-3",
                    isToday && "ring-2 ring-line-2",
                  )}
                >
                  {i + 1}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
