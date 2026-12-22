interface RepoPlan {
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

const STATIC_ROOTS = ["", "public/", "dist/", "docs/", "src/"];
const findStatic = (files: ReadonlySet<string>) => STATIC_ROOTS.find((dir) => files.has(`${dir}index.html`));

function readScripts(packageJson: string): Record<string, string> | null {
  try {
    const parsed = JSON.parse(packageJson) as PackageJson;
    return Object.fromEntries(
      Object.entries(parsed.scripts ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
  } catch {
    return null;
  }
}
const findManager = (files: ReadonlySet<string>): Exclude<RepoPlan["manager"], "none"> =>
  files.has("pnpm-lock.yaml")
    ? "pnpm"
    : files.has("yarn.lock")
      ? "yarn"
      : files.has("bun.lock") || files.has("bun.lockb")
        ? "bun"
        : "npm";
const findTest = (scripts: Record<string, string>, run: string): string | null =>
  scripts.test && !/no test specified/i.test(scripts.test) ? `${run} test` : null;

/** Works out how to install, start and test a repo from its root folder. */
export function planRepo(rootFiles: readonly string[], packageJson: string | null, staticServer: string): PlanResult {
  const files = new Set(rootFiles);
  const staticRoot = findStatic(files);
  const serveStatic = `node ${staticServer} ./${staticRoot ?? ""}`;
  if (packageJson === null) {
    if (staticRoot === undefined) {
      return { ok: false, reason: "The repo has no package.json or index.html in its root folder." };
    }
    return { ok: true, plan: { manager: "none", install: null, start: serveStatic, test: null } };
  }
  const scripts = readScripts(packageJson);
  if (!scripts) return { ok: false, reason: "The repo's package.json is not valid JSON." };
  const manager = findManager(files);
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
  const test = findTest(scripts, run);
  return { ok: true, plan: { manager, install: INSTALL[manager], start, test } };
}

export interface ProductionPlan {
  install: string | null;
  build: string | null;
  serve: string;
  test: string | null;
}

const DEV_SERVER =
  /react-scripts start|\bvite(\s+dev|\s+serve|\s+--|\s*$)|webpack(-dev-server|\s+serve)|\b(next|astro|nuxt|remix|gatsby) dev(elop)?\b|\bng serve|\bnodemon\b|parcel (?!build)/;

/** Works out how to build and serve a repo the way its visitors get it. A dev server says nothing about speed. */
export function planProduction(
  rootFiles: readonly string[],
  packageJson: string | null,
  staticServer: string,
): { ok: true; plan: ProductionPlan } | { ok: false; reason: string } {
  const files = new Set(rootFiles);
  const staticRoot = findStatic(files);
  const serveStatic = `node ${staticServer} ./${staticRoot ?? ""}`;
  if (packageJson === null) {
    return staticRoot === undefined
      ? { ok: false, reason: "The folder has no package.json or index.html." }
      : { ok: true, plan: { install: null, build: null, serve: serveStatic, test: null } };
  }
  const scripts = readScripts(packageJson);
  if (!scripts) return { ok: false, reason: "The package.json is not valid JSON." };
  const manager = findManager(files);
  const run = RUN[manager];
  const start = scripts.start && !DEV_SERVER.test(scripts.start) ? `NODE_ENV=production ${run} start` : null;
  const plan = (build: string | null, serve: string) => ({
    ok: true as const,
    plan: { install: INSTALL[manager], build, serve, test: findTest(scripts, run) },
  });
  if (scripts.build) {
    const build = `${run} build`;
    if (start) return plan(build, start);
    // Which folder it lands in shows only after the build. Preview servers do not compress, and real hosts do.
    const otherwise = scripts.preview ? `exec ${run} preview` : 'echo "The build left no index.html"; exit 1';
    return plan(
      build,
      `for d in dist build out public _site dist/client; do [ -f $d/index.html ] && exec node ${staticServer} ./$d --app; done; ${otherwise}`,
    );
  }
  if (start) return plan(null, start);
  if (staticRoot !== undefined) return plan(null, serveStatic);
  return { ok: false, reason: "It has no build or start script for production." };
}
