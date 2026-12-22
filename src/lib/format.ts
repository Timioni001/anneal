import type { ControlOutcome } from "@shared/press";
import type { AuditStatus, Category, HealStatus, Severity } from "@shared/types";

export const hostOf = (url: string): string => new URL(url).host.replace(/^www\./, "");
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function timeAgo(at: number, now = Date.now()): string {
  const seconds = Math.round((at - now) / 1000);
  for (const [unit, size] of [
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ] as const) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
export const clock = (at: number): string =>
  new Date(at).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
export const longDate = (at: number): string =>
  new Date(at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};
export const CATEGORY_LABEL: Record<Category, string> = {
  crash: "Crash",
  network: "Failed request",
  broken_link: "Dead link",
  broken_asset: "Missing file",
  slow: "Slow page",
  mixed_content: "Insecure content",
  api_error: "API error",
  dead_button: "Dead button",
  security: "Security",
};
export const OUTCOME_LABEL: Record<ControlOutcome, string> = {
  dead: "Does nothing",
  breaks: "Breaks",
  works: "Works",
  held: "Works, tries to save",
  quiet: "No visible answer",
  skipped: "Skipped",
  listed: "Not pressed",
};
export const HEAL_LABEL: Record<HealStatus, string> = {
  pending: "Not attempted",
  reproduced: "Reproduced",
  not_reproduced: "Not reproduced",
  patched: "Patched, not verified",
  verified: "Fix verified",
  failed: "No fix found",
};
export const STATUS_LABEL: Record<AuditStatus, string> = {
  queued: "Waiting to start",
  mapping: "Mapping the site",
  probing: "Opening every page",
  grouping: "Grouping the errors",
  healing: "Testing fixes",
  done: "Finished",
  failed: "Stopped",
};
export const isRunning = (status: AuditStatus): boolean => status !== "done" && status !== "failed";

/** Words for the score, so the number never stands alone. */
export const scoreLabel = (score: number): string =>
  score >= 95 ? "Solid" : score >= 80 ? "Minor cracks" : score >= 50 ? "Cracked" : "Breaking";
