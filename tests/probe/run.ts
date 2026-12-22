import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { ProbeConfig } from "../../probe/config";
import { SANDBOX_FILES } from "../../shared/generated/sandboxFiles";
import { buildReproTest } from "../../shared/reproTest";
import { parseRobots } from "../../shared/robots";
import type { RawError } from "../../shared/types";
import type { Site } from "./site";

const run = promisify(execFile);

/** A folder with the sandbox files. Inside node_modules so the scripts resolve playwright, as they do in a sandbox. */
export function makeWork(): string {
  mkdirSync("node_modules/.cache", { recursive: true });
  const work = mkdtempSync(resolve("node_modules/.cache/probe-"));
  for (const [name, text] of Object.entries(SANDBOX_FILES)) writeFileSync(join(work, name), text);
  return work;
}

export async function runProbe(
  site: Site,
  work: string,
  name: string,
  over: Partial<ProbeConfig>,
): Promise<Record<string, unknown>[]> {
  const outDir = join(work, name);
  const config: ProbeConfig = {
    origin: site.origin,
    urls: [],
    outDir,
    readOnly: true,
    press: false,
    secure: false,
    maxCorsChecks: 5,
    maxControls: 60,
    maxControlsPerPage: 40,
    allowHosts: [site.host],
    robots: parseRobots("User-agent: *\nDisallow: /secret"),
    intervalMs: 300,
    maxMs: 80_000,
    maxLinkChecks: 5,
    slowPageMs: 6000,
    maxErrorsPerPage: 25,
    ...over,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "config.json"), JSON.stringify(config));
  await run("node", [join(work, "probe.mjs"), join(outDir, "config.json")]);
  return readFileSync(join(outDir, "results.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** Runs the repro test of every error against the site. */
export async function verdict(site: Site, work: string, errors: RawError[]) {
  const dir = mkdtempSync(join(work, "repro-"));
  errors.forEach((error, i) =>
    writeFileSync(
      join(dir, `f${i}.spec.js`),
      buildReproTest({
        kind: error.kind,
        category: error.category,
        origin: site.origin,
        pagePath: new URL(error.pageUrl).pathname,
        message: error.message,
        slowMs: 6000,
        ...(error.control ? { control: error.control } : {}),
        ...(error.security ? { security: error.security } : {}),
        ...(error.exchange ? { resourceUrl: error.exchange.url } : {}),
      }),
    ),
  );
  const { stdout } = await run(
    "npx",
    ["playwright", "test", "-c", join(work, "playwright.config.mjs"), "--trace", "off", "--workers", "4"],
    { env: { ...process.env, ANNEAL_TESTS: dir, HTTPS_PROXY: "", BASE_URL: site.origin } },
  ).catch((error: { stdout: string }) => error);
  const text = stdout.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
  return { text, assertions: text.match(/^ {4}(Error: )?.*expect\(/gm)?.length ?? 0 };
}
