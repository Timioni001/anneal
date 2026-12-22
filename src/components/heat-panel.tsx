import type { ReactNode } from "react";
import { HeatCanvas } from "./heat-canvas";
import { cx } from "./ui";

/** Dark in both themes, because hot metal only glows in the dark. */
export function HeatPanel({ heat, className, children }: { heat: number; className?: string; children: ReactNode }) {
  return (
    <div
      className={cx(
        "on-night relative isolate overflow-hidden rounded-xl bg-night text-night-ink",
        heat > 0.5 ? "molten" : "steel-glow",
        className,
      )}
    >
      <HeatCanvas heat={heat} className="-z-10" />
      {/* Keeps the words readable whatever the metal does behind them. */}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-linear-to-t from-night via-night/80 to-night/20 lg:bg-linear-to-r lg:from-night lg:via-night/75 lg:to-transparent"
      />
      {children}
    </div>
  );
}
