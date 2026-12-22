import { Check, CircleDashed, Crown, Flame, Minus, Shuffle, X } from "lucide-react";
import { EVOLVE, type VersionStatus } from "@shared/evolve";
import { ancestry, bestLabel, OPERATOR_LABEL, percentOf, VERSION_LABEL, type Run, type Version } from "@/lib/evolve";
import { cx } from "./ui";

const ROW = 104;
const TOP = 52;
const ICON: Record<VersionStatus, typeof Check> = {
  testing: Flame,
  better: Check,
  wandered: Shuffle,
  rejected: Minus,
  died: X,
  empty: CircleDashed,
};
/** A version keeps the colour of the heat it was made in: orange, straw, then steel. */
const warmth = (version: Version): string => {
  const heat = version.temperature / EVOLVE.startTemperature;
  return heat > 0.6 ? "bg-high-fill" : heat > 0.2 ? "bg-medium-fill" : "bg-steel-fill";
};

/** Generations go down, machines go across. */
export function FamilyTree({
  run,
  versions,
  selected,
  onSelect,
}: {
  run: Run;
  versions: readonly Version[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const lanes = EVOLVE.machines;
  const x = (version: Version) => (version.generation === 0 ? 50 : ((version.machine + 0.5) / lanes) * 100);
  const y = (version: Version) => TOP + version.generation * ROW;
  const byId = new Map(versions.map((version) => [version._id as string, version]));
  const winning = ancestry(versions, run.bestId);
  const height = TOP + run.generations * ROW + 64;
  const line = (from: Version, to: Version) => {
    const [ax, ay, bx, by] = [x(from), y(from), x(to), y(to)];
    // Straight down would run through the versions in between, which are no part of this line.
    if (ax === bx && by - ay > ROW)
      return `M ${ax} ${ay} C ${ax + 15} ${ay + ROW * 0.4}, ${bx + 15} ${by - ROW * 0.4}, ${bx} ${by}`;
    return `M ${ax} ${ay} C ${ax} ${ay + ROW * 0.55}, ${bx} ${by - ROW * 0.55}, ${bx} ${by}`;
  };
  const links = versions.flatMap((version) =>
    ([version.parentId, version.partnerId] as const).flatMap((id, index) => {
      const from = id && byId.get(id);
      return from ? [{ key: `${version._id}-${index}`, from, to: version, partner: index === 1 }] : [];
    }),
  );
  return (
    <div className="relative" style={{ height }}>
      {/* The lines stretch with the panel. Their width does not. */}
      <svg aria-hidden viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
        {links.map(({ key, from, to, partner }) => {
          const alive = winning.has(to._id) && winning.has(from._id);
          return (
            <path
              key={key}
              d={line(from, to)}
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth={alive ? 3 : 1.5}
              strokeDasharray={partner ? "5 5" : undefined}
              className={cx(
                "transition-[stroke] duration-700",
                alive ? "stroke-steel-fill" : to.status === "testing" ? "stroke-high-fill" : "stroke-night-line",
              )}
            />
          );
        })}
      </svg>
      {Array.from({ length: run.generations }, (_, index) => (
        <span
          key={index}
          aria-hidden
          className={cx(
            "absolute left-1 font-mono text-xs transition-colors",
            index < run.generation ? "text-night-muted" : "text-night-line",
          )}
          style={{ top: TOP + (index + 1) * ROW - 8 }}
        >
          {index + 1}
        </span>
      ))}
      <ol aria-label="Every version, from the original to the last generation">
        {versions.map((version) => {
          const best = version._id === run.bestId;
          const Icon = best ? Crown : ICON[version.status];
          const kept = version.status === "better";
          const name = version.operator ? OPERATOR_LABEL[version.operator] : "Choosing";
          const gain =
            version.energy !== null && version.generation > 0
              ? `${percentOf(version.energy) > 0 ? "+" : ""}${percentOf(version.energy)}%`
              : "";
          return (
            <li
              key={version._id}
              className="absolute -translate-x-1/2 -translate-y-5.5"
              style={{ left: `${x(version)}%`, top: y(version) }}
            >
              <button
                type="button"
                onClick={() => onSelect(version._id)}
                aria-pressed={selected === version._id}
                className="group flex w-24 animate-rise flex-col items-center gap-1 rounded-md sm:w-32"
              >
                <span
                  className={cx(
                    "grid size-11 place-items-center rounded-full bg-night transition-shadow duration-500 group-aria-pressed:outline-2 group-aria-pressed:outline-offset-3 group-aria-pressed:outline-night-ink",
                    best && "shadow-[0_0_28px_4px_rgb(63_143_210/0.55)]",
                    version.status === "testing" && "shadow-[0_0_30px_6px_rgb(255_106_31/0.6)]",
                  )}
                >
                  <span
                    className={cx(
                      "grid size-full place-items-center rounded-full border-2 transition-colors duration-500",
                      best
                        ? "border-night-ink bg-steel-fill text-night"
                        : version.status === "testing"
                          ? "animate-pulse-soft border-transparent bg-high-fill text-night"
                          : kept
                            ? cx("border-transparent text-night", warmth(version))
                            : version.status === "wandered"
                              ? "border-medium-fill text-medium-fill"
                              : "border-night-line text-night-muted",
                    )}
                  >
                    <Icon aria-hidden className="size-5" />
                  </span>
                </span>
                <span className="flex flex-col items-center bg-night/80 px-1 text-center leading-tight">
                  <span
                    className={cx("text-[0.8125rem] font-medium", kept || best ? "text-night-ink" : "text-night-muted")}
                  >
                    {name}
                  </span>
                  <span className="font-mono text-xs text-night-muted tabular-nums">{gain}</span>
                </span>
                <span className="sr-only">
                  {version.generation > 0 && `Generation ${version.generation}, machine ${version.machine + 1}: `}
                  {version.title}. {best ? bestLabel(run) : VERSION_LABEL[version.status]}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function TreeLegend() {
  const items = [
    ["testing", "Being tested"],
    ["better", "Faster, kept"],
    ["wandered", "Slower, kept while hot"],
    ["rejected", "Not faster, dropped"],
    ["died", "Broke something, destroyed"],
  ] as const;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-night-muted">
      {items.map(([status, label]) => {
        const Icon = ICON[status];
        return (
          <li key={status} className="inline-flex items-center gap-1.5">
            <Icon aria-hidden className="size-4" /> {label}
          </li>
        );
      })}
    </ul>
  );
}
