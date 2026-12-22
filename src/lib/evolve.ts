import type { FunctionReturnType } from "convex/server";
import { type api } from "@convex/_generated/api";
import { EVOLVE, gainOf, type Operator, type RunStatus, type VersionStatus } from "@shared/evolve";

type Found = NonNullable<FunctionReturnType<typeof api.evolution.getRun>>;
export type Run = Found["run"];
export type Version = Found["versions"][number];

export const RUN_LABEL: Record<RunStatus, string> = {
  queued: "Waiting for its turn",
  preparing: "Setting up the machines",
  evolving: "Evolving",
  proving: "Final race",
  done: "Finished",
  failed: "Stopped",
};
export const VERSION_LABEL: Record<VersionStatus, string> = {
  testing: "Being tested",
  better: "Faster, kept",
  wandered: "Kept while hot",
  rejected: "Not faster",
  died: "Broke something",
  empty: "Nothing to change",
};
export const OPERATOR_LABEL: Record<Operator, string> = {
  origin: "Original",
  images: "Images",
  lazy: "Lazy images",
  defer: "Scripts",
  fonts: "Fonts",
  hero: "Main image",
  rewrite: "New code",
  cross: "Combined",
};

export const runIsOver = (run: Run): boolean => run.status === "done" || run.status === "failed";
/** 1 is hot, 0 is cold. */
export const heatOf = (run: Run): number =>
  run.status === "done" ? 0 : run.status === "proving" ? 0.1 : Math.max(0.2, run.temperature / EVOLVE.startTemperature);

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`;
export const size = (bytes: number): string =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
export const percentOf = (energy: number): number => Math.round(gainOf(energy) * 100);
export const gainLabel = (energy: number): string => {
  const gain = percentOf(energy);
  return gain > 0 ? `${gain}% faster` : gain < 0 ? `${-gain}% slower` : "Same speed";
};

/** The versions a winner is made of, oldest first. */
export function ancestry(versions: readonly Version[], id: string | null): Set<string> {
  const byId = new Map(versions.map((version) => [version._id as string, version]));
  const found = new Set<string>();
  const visit = (next: string | null): void => {
    const version = next && byId.get(next);
    if (!version || found.has(version._id)) return;
    found.add(version._id);
    visit(version.parentId);
    visit(version.partnerId);
  };
  visit(id);
  return found;
}

export const bestLabel = (run: Run): string => (run.status === "done" ? "The winner" : "Best so far");

/** Changed images take pages of a diff and say nothing. This keeps the code and counts the images. */
export function splitDiff(diff: string): { code: string; binary: number } {
  const files = diff.split(/^(?=diff --git )/m);
  const code = files.filter((file) => !/^(Binary files|GIT binary patch)/m.test(file));
  return { code: code.join(""), binary: files.length - code.length };
}
