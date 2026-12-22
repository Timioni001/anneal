import { Check } from "lucide-react";
import type { AuditMode, AuditStatus } from "@shared/types";
import { cx } from "./ui";

const PHASES: { status: AuditStatus; label: string }[] = [
  { status: "mapping", label: "Map" },
  { status: "probing", label: "Probe" },
  { status: "grouping", label: "Group" },
  { status: "healing", label: "Fix" },
];

export function PhaseTrack({ status, mode }: { status: AuditStatus; mode: AuditMode }) {
  const phases = PHASES.filter((phase) => mode === "heal" || phase.status !== "healing");
  const at = status === "done" ? phases.length : phases.findIndex((phase) => phase.status === status);
  return (
    <ol className="flex gap-2" aria-label="Progress">
      {phases.map((phase, index) => {
        const state = index < at ? "done" : index === at ? "now" : "next";
        return (
          <li key={phase.status} aria-current={state === "now" ? "step" : undefined} className="min-w-0 flex-1">
            <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-night-line">
              <span
                className={cx(
                  "block h-full rounded-full bg-night-ink",
                  state === "next" ? "w-0" : "w-full",
                  state === "now" && "animate-pulse-soft",
                )}
              />
            </span>
            <span
              className={cx(
                "mt-2 flex items-center gap-1.5 text-sm",
                state === "next" ? "text-night-muted" : "text-night-ink",
              )}
            >
              {state === "done" && <Check aria-hidden className="size-3.5" />}
              {phase.label}
              <span className="sr-only">
                {state === "done" ? ", done" : state === "now" ? ", in progress" : ", not started"}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
