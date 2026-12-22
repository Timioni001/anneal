import type { ControlOutcome } from "./press";

/**
 * The rules of evolution, shared by the backend, the machines and the UI.
 * Energy is how slow a version is next to the original, as in metal: 0 is the
 * original, below 0 is faster. Temperature is how much worse a step may be.
 */

export const RUN_STATUSES = ["queued", "preparing", "evolving", "proving", "done", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/**
 * testing: on a machine now. better: faster than its parent. wandered: slower, but kept while hot.
 * rejected: works, not worth keeping. died: broke the app. empty: there was nothing to change.
 */
export const VERSION_STATUSES = ["testing", "better", "wandered", "rejected", "died", "empty"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

export const OPERATORS = ["origin", "images", "lazy", "defer", "fonts", "hero", "rewrite", "cross"] as const;
export type Operator = (typeof OPERATORS)[number];
/** Changes that need no model, so they cost nothing. */
const FREE_OPERATORS = ["images", "lazy", "defer", "fonts", "hero"] as const satisfies readonly Operator[];

export const EVOLVE = {
  machines: 3,
  generations: 5,
  samples: 3,
  proofSamples: 5,
  pages: 3,
  controls: 12,
  /** A step has to beat the measuring error by this much at least. */
  minGain: 0.01,
  /** Share of a page that may look different. Smaller images are never pixel for pixel the same. */
  maxVisualChange: 0.03,
  startTemperature: 0.12,
  tokensPerRun: 120_000,
  maxPatchBytes: 20_000_000,
} as const;

export interface Speed {
  /** Milliseconds until something shows, and until the main content does. */
  fcp: number;
  lcp: number;
  /** Milliseconds the page could not react because a script was running. */
  blocked: number;
  bytes: number;
}

export interface PageBehaviour {
  path: string;
  status: number;
  title: string;
  lines: string[];
  links: string[];
  controls: Record<string, ControlOutcome>;
  errors: string[];
  /** Share of the page that looks different from the first picture taken on this machine. */
  visual: number;
}

export interface SeenImage {
  src: string;
  shownWidth: number;
  aboveFold: boolean;
  hero: boolean;
}

export interface PageReport {
  path: string;
  behaviour: PageBehaviour;
  samples: Speed[];
  images: SeenImage[];
  heaviest: { url: string; type: string; bytes: number }[];
}

export interface Frame {
  at: number;
  /** A small JPEG as base64. */
  jpeg: string;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const METRICS = ["fcp", "lcp", "blocked", "bytes"] as const;

const collapse = (rows: readonly Speed[], how: (values: number[]) => number): Speed => {
  const of = (name: keyof Speed) => Math.round(how(rows.map((row) => row[name])));
  return { fcp: of("fcp"), lcp: of("lcp"), blocked: of("blocked"), bytes: of("bytes") };
};
export const typical = (samples: readonly Speed[]): Speed => collapse(samples, median);
/** One number per metric for the whole app: the average over its pages. */
export const overall = (pages: readonly PageReport[]): Speed =>
  collapse(
    pages.map((page) => typical(page.samples)),
    mean,
  );

const WEIGHT: Speed = { fcp: 0.2, lcp: 0.45, blocked: 0.15, bytes: 0.2 };
/** Keeps a change from 2 ms to 4 ms from counting as "twice as slow". */
const FLOOR: Speed = { fcp: 100, lcp: 100, blocked: 100, bytes: 20_000 };

/** Log ratios, so halving and doubling weigh the same and small wins add up. */
export function energy(now: Speed, base: Speed): number {
  return METRICS.reduce(
    (sum, name) => sum + WEIGHT[name] * Math.log((now[name] + FLOOR[name]) / (base[name] + FLOOR[name])),
    0,
  );
}
/** 0.25 means a quarter faster than the original, by the same mix. */
export const gainOf = (value: number): number => 1 - Math.exp(value);

/** Halves every generation and ends at zero, when only real gains count. */
export function temperatureAt(generation: number, generations: number): number {
  return generation >= generations ? 0 : EVOLVE.startTemperature * 0.5 ** (generation - 1);
}

/** The Metropolis rule. While hot, a worse version may live, because the way to a better one can lead through it. */
export function decide(
  delta: number,
  temperature: number,
  noise: number,
  roll: number,
): Extract<VersionStatus, "better" | "wandered" | "rejected"> {
  if (delta < -Math.max(EVOLVE.minGain, noise)) return "better";
  if (temperature <= 0) return "rejected";
  return roll < Math.exp(-Math.max(0, delta) / temperature) * 0.5 ? "wandered" : "rejected";
}

/** What stayed the same between two looks at the original. Clocks and tickers drop out. */
export function steady(first: PageBehaviour, second: PageBehaviour): PageBehaviour {
  const both = (a: string[], b: string[]) => a.filter((item) => b.includes(item));
  return {
    ...first,
    title: first.title === second.title ? first.title : "",
    lines: both(first.lines, second.lines),
    links: both(first.links, second.links),
    controls: Object.fromEntries(
      Object.entries(first.controls).filter(([name, outcome]) => second.controls[name] === outcome),
    ),
    errors: [...new Set([...first.errors, ...second.errors])],
    visual: Math.max(first.visual, second.visual),
  };
}

const ANSWERED: ReadonlySet<ControlOutcome> = new Set(["works", "held"]);

/** Why a version is no longer the same app, or null if a visitor would not notice. */
export function behaviourProblem(base: readonly PageBehaviour[], now: readonly PageBehaviour[]): string | null {
  for (const before of base) {
    const { path } = before;
    const after = now.find((page) => page.path === path);
    if (!after) return `${path} no longer opens`;
    if (after.status !== before.status) return `${path} answers ${after.status} instead of ${before.status}`;
    if (before.title && after.title !== before.title) return `The title of ${path} changed`;
    const error = after.errors.find((message) => !before.errors.includes(message));
    if (error) return `${path} throws a new error: ${error.slice(0, 160)}`;
    const line = before.lines.find((text) => !after.lines.includes(text));
    if (line) return `“${line.slice(0, 80)}” is missing from ${path}`;
    const link = before.links.find((href) => !after.links.includes(href));
    if (link) return `The link to ${link.slice(0, 80)} is gone from ${path}`;
    for (const [name, outcome] of Object.entries(before.controls)) {
      if (ANSWERED.has(outcome) && !ANSWERED.has(after.controls[name] ?? "dead"))
        return `“${name}” on ${path} stopped working`;
    }
    if (after.visual > before.visual + EVOLVE.maxVisualChange)
      return `${path} looks different: ${Math.round(after.visual * 100)}% of the page changed`;
  }
  return null;
}

/** How often a random load of the new version beat a random load of the old one. */
export function wins(before: readonly number[], after: readonly number[]): { won: number; of: number } {
  let won = 0;
  for (const old of before) for (const now of after) if (now < old) won++;
  return { won, of: before.length * after.length };
}

/** Rewrites need a model and crossing needs a partner. Free changes run out, so a rewrite is likelier later on. */
export function pickOperators(
  options: { rewrite: boolean; partner: boolean; generation: number; tried: readonly Operator[] },
  random: () => number,
): Operator[] {
  const weight = (operator: Operator): number => {
    if (operator === "cross") return options.partner ? 3 : 0;
    if (operator === "rewrite") return options.rewrite ? 1 + options.generation : 0;
    return options.tried.includes(operator) ? 0.15 : 1.5;
  };
  // A weighted shuffle: the machine takes the first one that finds something to change.
  return (["cross", "rewrite", ...FREE_OPERATORS] as Operator[])
    .filter((operator) => weight(operator) > 0)
    .map((operator) => ({ operator, key: random() ** (1 / weight(operator)) }))
    .sort((a, b) => b.key - a.key)
    .map(({ operator }) => operator);
}
