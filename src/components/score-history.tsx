import { useState } from "react";
import { useLocation } from "wouter";
import { longDate, scoreLabel } from "@/lib/format";

export interface ScorePoint {
  id: string;
  slug: string;
  at: number;
  score: number;
}
const W = 640;
const H = 200;
const PAD = { left: 8, right: 8, top: 12, bottom: 12 };

/** One line, one axis. Points are links to their audit. The table below holds the same numbers. */
export function ScoreHistory({ points }: { points: readonly ScorePoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [, navigate] = useLocation();
  const x = (index: number) =>
    PAD.left + (points.length === 1 ? 0.5 : index / (points.length - 1)) * (W - PAD.left - PAD.right);
  const y = (score: number) => PAD.top + (1 - score / 100) * (H - PAD.top - PAD.bottom);
  const shown = points[active ?? points.length - 1]!;
  const nearest = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((_, index) => {
      if (Math.abs(x(index) - at) < Math.abs(x(best) - at)) best = index;
    });
    return best;
  };
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2" aria-hidden>
        <span className="font-display text-3xl font-semibold tabular-nums">{shown.score}</span>
        <span className="text-sm text-ink-2">
          {scoreLabel(shown.score)}, {longDate(shown.at)}
        </span>
      </p>
      <div aria-hidden className="relative mt-3 pl-9">
        {[0, 50, 100].map((tick) => (
          <span
            key={tick}
            className="absolute left-0 w-7 -translate-y-1/2 text-right text-xs text-ink-3 tabular-nums"
            style={{ top: `${(y(tick) / H) * 100}%` }}
          >
            {tick}
          </span>
        ))}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          aria-hidden
          className="block w-full cursor-pointer touch-pan-y"
          onPointerMove={(event) => setActive(nearest(event))}
          onPointerLeave={() => setActive(null)}
          onClick={(event) =>
            navigate(`/a/${points[nearest(event as unknown as React.PointerEvent<SVGSVGElement>)]!.slug}`)
          }
        >
          {[0, 50, 100].map((tick) => (
            <line
              key={tick}
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(tick)}
              y2={y(tick)}
              className="stroke-line"
              strokeWidth={1}
            />
          ))}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              className="stroke-line-2"
              strokeWidth={1}
            />
          )}
          <polyline
            points={points.map((point, index) => `${x(index)},${y(point.score)}`).join(" ")}
            fill="none"
            className="stroke-ink"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {points.map(
            (point, index) =>
              (points.length <= 14 || index === points.length - 1 || index === active) && (
                <circle
                  key={point.id}
                  cx={x(index)}
                  cy={y(point.score)}
                  r={index === active ? 6 : 4.5}
                  strokeWidth={2}
                  className="fill-ink stroke-card"
                />
              ),
          )}
        </svg>
      </div>
    </div>
  );
}
