export interface KnownRegression {
  findingKey: string;
  /** Set while the bug is considered fixed. */
  fixed: boolean;
}
export interface SeenFinding {
  findingKey: string;
  /** Page the bug was seen on. Decides whether this audit could have seen it again. */
  sourcePath: string;
}
export interface RegressionDiff {
  added: string[];
  fixed: string[];
  reappeared: string[];
  persisting: string[];
  /** Seen last time, but this audit never opened the page, so nothing is claimed. */
  unchecked: string[];
}

/** Compares this audit with the site's last finished one. */
export function diffRegressions(input: {
  previous: readonly SeenFinding[];
  current: readonly SeenFinding[];
  known: readonly KnownRegression[];
  probedPaths: ReadonlySet<string>;
}): RegressionDiff {
  const previousKeys = new Set(input.previous.map((f) => f.findingKey));
  const currentKeys = new Set(input.current.map((f) => f.findingKey));
  const known = new Map(input.known.map((k) => [k.findingKey, k]));
  const diff: RegressionDiff = {
    added: [],
    fixed: [],
    reappeared: [],
    persisting: [],
    unchecked: [],
  };
  for (const key of currentKeys) {
    if (known.get(key)?.fixed) diff.reappeared.push(key);
    else if (previousKeys.has(key) || known.has(key)) diff.persisting.push(key);
    else diff.added.push(key);
  }
  const handled = new Set<string>();
  for (const finding of input.previous) {
    if (currentKeys.has(finding.findingKey) || handled.has(finding.findingKey)) continue;
    handled.add(finding.findingKey);
    const list = input.probedPaths.has(finding.sourcePath) ? diff.fixed : diff.unchecked;
    list.push(finding.findingKey);
  }
  return diff;
}
