import { cx } from "./ui";
import { scoreLabel } from "@/lib/format";

const TICKS = 41;

/** Half-circle dial of ticks, like a furnace gauge. Cooled steel is good. */
export function Gauge({
  score,
  night = false,
  className,
}: {
  score: number | null;
  night?: boolean;
  className?: string;
}) {
  const lit = score === null ? 0 : Math.round((score / 100) * TICKS);
  const tone =
    score === null
      ? ""
      : score >= 80
        ? "stroke-steel-fill"
        : score >= 50
          ? "stroke-medium-fill"
          : "stroke-critical-fill";
  return (
    <div className={cx("relative w-full max-w-64", className)}>
      <svg viewBox="0 0 200 108" aria-hidden className="block w-full">
        {Array.from({ length: TICKS }, (_, i) => {
          const angle = Math.PI * (1 - i / (TICKS - 1));
          const [x, y] = [Math.cos(angle), -Math.sin(angle)];
          const on = i < lit;
          return (
            <line
              key={i}
              x1={100 + x * 74}
              y1={100 + y * 74}
              x2={100 + x * 95}
              y2={100 + y * 95}
              strokeWidth={4}
              strokeLinecap="round"
              className={cx(
                "transition-[stroke] duration-500",
                on ? tone : night ? "stroke-night-line" : "stroke-line-2",
              )}
              style={{ transitionDelay: `${i * 14}ms` }}
            />
          );
        })}
      </svg>
      <p className="absolute inset-x-0 bottom-0 text-center">
        <span className="block font-display text-5xl leading-none font-semibold tracking-tight tabular-nums">
          {score ?? "--"}
        </span>
        <span className={cx("mt-1 block text-sm", night ? "text-night-muted" : "text-ink-2")}>
          {score === null ? "No score yet" : scoreLabel(score)}
          <span className="sr-only">, health score out of 100</span>
        </span>
      </p>
    </div>
  );
}
