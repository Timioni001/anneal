import type { Severity } from "./types";

export interface BriefingInput {
  /** The audited origin, e.g. https://app.example.com. */
  origin: string;
  findingCounts: Record<Severity, number>;
  /** Plain-English category names of the sealed proof capsules, most severe first. */
  provenCategories: string[];
  /** The owner-only security total, when there is one. */
  securityCount: number;
  secured: boolean;
}

const SEVERITY_WORD: Record<Severity, string> = {
  critical: "critical",
  high: "high",
  medium: "medium",
  low: "low",
};

const list = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const host = (origin: string): string => {
  try {
    return new URL(origin).host.replace(/^www\./, "");
  } catch {
    return origin;
  }
};

/**
 * The words Anneal speaks for one audit: a short, plain security briefing. It names counts and
 * proven categories only, never a secret value, so it is safe to voice and to share.
 */
export function briefingScript(input: BriefingInput): string {
  const site = host(input.origin);
  const total = (Object.keys(input.findingCounts) as Severity[]).reduce(
    (sum, severity) => sum + input.findingCounts[severity],
    0,
  );
  const lines: string[] = [`Security briefing for ${site}.`];

  if (input.securityCount === 0 && total === 0) {
    lines.push(
      input.secured
        ? "Anneal checked every page and found nothing to report. No secrets, open data or open access."
        : "Anneal found nothing to report on this run.",
    );
    return lines.join(" ");
  }

  const parts = (Object.keys(input.findingCounts) as Severity[])
    .filter((severity) => input.findingCounts[severity] > 0)
    .map((severity) => `${input.findingCounts[severity]} ${SEVERITY_WORD[severity]}`);
  if (parts.length > 0) {
    lines.push(`Anneal found ${list(parts)} ${total === 1 ? "issue" : "issues"} in what visitors can reach.`);
  }

  if (input.securityCount > 0) {
    lines.push(
      `It confirmed ${input.securityCount} security ${input.securityCount === 1 ? "finding" : "findings"} by breaking in on a copy of your app.`,
    );
    if (input.provenCategories.length > 0) {
      lines.push(`The proven categories are ${list(input.provenCategories)}.`);
    }
    lines.push("Each one is sealed in a proof capsule you can verify for yourself. Start with the critical findings.");
  }

  return lines.join(" ");
}
