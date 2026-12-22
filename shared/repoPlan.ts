export interface RepoPlan {
  manager: "npm" | "pnpm" | "yarn" | "bun" | "none";
  /** Commands run once, in order. Each entry may fall back with `||`. */
  install: string | null;
  start: string;
  test: string | null;
}
export type PlanResult = { ok: true; plan: RepoPlan } | { ok: false; reason: string };

interface PackageJson {
  scripts?: Record<string, unknown>;
}

const NPM = "npm install --no-audit --no-fund";
const INSTALL: Record<Exclude<RepoPlan["manager"], "none">, string> = {
  npm: `npm ci --no-audit --no-fund || ${NPM}`,
  pnpm: "npx -y pnpm@10 install --frozen-lockfile || npx -y pnpm@10 install --no-frozen-lockfile",
  yarn: "corepack enable; COREPACK_ENABLE_DOWNLOAD_PROMPT=0 yarn install",
  bun: "npx -y bun install",
};
const RUN: Record<Exclude<RepoPlan["manager"], "none">, string> = {
  npm: "npm run",
  pnpm: "npx -y pnpm@10 run",
  yarn: "COREPACK_ENABLE_DOWNLOAD_PROMPT=0 yarn run",
  bun: "npx -y bun run",
};

/** Works out how to install, start and test a repo from its root folder. */
export function planRepo(rootFiles: readonly string[], packageJson: string | null, staticServer: string): PlanResult {
  const files = new Set(rootFiles);
  const staticRoot = ["", "public/", "dist/", "docs/", "src/"].find((dir) => files.has(`${dir}index.html`));
  const serveStatic = `node ${staticServer} ./${staticRoot ?? ""}`;
  if (packageJson === null) {
    if (staticRoot === undefined) {
      return { ok: false, reason: "The repo has no package.json or index.html in its root folder." };
    }
    return { ok: true, plan: { manager: "none", install: null, start: serveStatic, test: null } };
  }
  let scripts: Record<string, string>;
  try {
    const parsed = JSON.parse(packageJson) as PackageJson;
    scripts = Object.fromEntries(
      Object.entries(parsed.scripts ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
  } catch {
    return { ok: false, reason: "The repo's package.json is not valid JSON." };
  }
  const manager = files.has("pnpm-lock.yaml")
    ? "pnpm"
    : files.has("yarn.lock")
      ? "yarn"
      : files.has("bun.lock") || files.has("bun.lockb")
        ? "bun"
        : "npm";
  const run = RUN[manager];
  let start: string;
  if (scripts.dev) start = `${run} dev`;
  else if (scripts.start) {
    const needsBuild = scripts.build && /\b(next|nuxt|astro|vite|remix-serve|serve)\b|dist|build/.test(scripts.start);
    start = needsBuild ? `${run} build && ${run} start` : `${run} start`;
  } else if (scripts.serve) start = `${run} serve`;
  else if (scripts.preview && scripts.build) start = `${run} build && ${run} preview`;
  else if (staticRoot !== undefined) start = serveStatic;
  else return { ok: false, reason: "The repo has no dev, start or serve script." };
  const test = scripts.test && !/no test specified/i.test(scripts.test) ? `${run} test` : null;
  return { ok: true, plan: { manager, install: INSTALL[manager], start, test } };
}
