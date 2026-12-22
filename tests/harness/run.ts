/** Runs the whole pipeline against local stand-ins: npm run test:pipeline -- [watch|heal|evolve [react]] */
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServices } from "./services";

const PORT = 4010;
const TARGET = "https://the-internet.herokuapp.com";
const PAGES = ["/", "/login", "/javascript_error", "/broken_images"];
const evolve = process.argv[2] === "evolve";
const heal = process.argv[2] !== "watch";
const keepOpen = process.argv.includes("--keep");

const services = await startServices(PORT, PAGES);
const env = { ...process.env, CONVEX_AGENT_MODE: "anonymous" };
const dev = spawn("npx", ["convex", "dev", "--typecheck", "disable", "--tail-logs", "disable"], {
  env,
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});
const stop = () => {
  services.close();
  try {
    process.kill(-dev.pid!, "SIGTERM");
  } catch {
    // It had already stopped.
  }
};
process.on("exit", stop);
process.on("SIGINT", () => process.exit(1));
process.on("SIGTERM", () => process.exit(1));

await new Promise<void>((done, fail) => {
  let output = "";
  const read = (chunk: Buffer) => {
    output += chunk.toString();
    if (output.includes("functions ready")) done();
    if (/validation failed|error TS|Unable to push/i.test(output)) fail(new Error(output));
  };
  dev.stdout.on("data", read);
  dev.stderr.on("data", read);
  dev.on("exit", () => fail(new Error(output)));
});

const dir = mkdtempSync(join(tmpdir(), "anneal-env-"));
const base = `http://127.0.0.1:${PORT}`;
const settings: Record<string, string | undefined> = {
  FIRECRAWL_API_KEY: "fc-local",
  FIRECRAWL_API_URL: `${base}/firecrawl`,
  DAYTONA_API_KEY: "local",
  DAYTONA_API_URL: `${base}/daytona/api`,
  SENTRY_DSN: `http://local@127.0.0.1:${PORT}/1`,
  SENTRY_API_URL: base,
  SENTRY_AUTH_TOKEN: "local",
  SENTRY_ORG: "local",
  SENTRY_FINDINGS_PROJECT: "findings",
  ANTHROPIC_API_KEY: "local",
  ANTHROPIC_BASE_URL: `${base}/anthropic`,
  HTTPS_PROXY: process.env.HTTPS_PROXY,
  NO_PROXY: "127.0.0.1,localhost",
};
writeFileSync(
  join(dir, "env"),
  Object.entries(settings)
    .flatMap(([k, v]) => (v ? [`${k}=${v}`] : []))
    .join("\n"),
);
const set = spawnSync("npx", ["convex", "env", "set", "--force", "--from-file", join(dir, "env")], {
  env,
  encoding: "utf8",
});
rmSync(dir, { recursive: true });
if (set.status !== 0) throw new Error(set.stderr);

if (evolve) {
  // A run that was cut short last time would keep its place in line.
  const reset = spawnSync("npx", ["convex", "import", "--replace-all", "-y", "tests/ui/fixture.zip"], {
    env,
    encoding: "utf8",
  });
  if (reset.status !== 0) throw new Error(reset.stderr);
}
const args = evolve
  ? [
      "tsx",
      "scripts/evolve-check.ts",
      ...(process.argv.includes("react") ? ["https://github.com/anneal-fixture/react"] : []),
    ]
  : ["tsx", "scripts/audit-check.ts", TARGET, ...(heal ? ["https://github.com/anneal-fixture/site"] : [])];
const code = await new Promise<number>((done) => {
  spawn("npx", args, { env, stdio: "inherit" }).on("exit", (status) => done(status ?? 1));
});
// Cleanup runs right after the audit ends.
await new Promise((done) => setTimeout(done, 3000));
const { log } = services;
console.log(
  "\nharness:",
  JSON.stringify({
    ...log,
    sandboxesCreated: log.sandboxesCreated.length,
    sandboxesDeleted: log.sandboxesDeleted.length,
  }),
);
const leaked = log.sandboxesCreated.filter((id) => !log.sandboxesDeleted.includes(id));
if (leaked.length > 0) console.error("sandboxes left running:", leaked);
if (keepOpen) {
  console.log("Services and Convex stay up. Press Ctrl+C to stop.");
  await new Promise(() => {});
}
process.exit(code || (leaked.length > 0 ? 1 : 0));
