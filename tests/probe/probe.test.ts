import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProbeConfig } from "../../probe/config";
// @ts-expect-error a plain script without types
import { render } from "../../scripts/embed-probe.mjs";
import { SANDBOX_FILES } from "../../shared/generated/sandboxFiles";
import { buildReproTest } from "../../shared/reproTest";
import { parseRobots } from "../../shared/robots";
import type { PageResult, RawError } from "../../shared/types";
import { startBrokenSite } from "./site";

const run = promisify(execFile);
// Inside node_modules so the scripts resolve playwright, as they do in a sandbox.
mkdirSync("node_modules/.cache", { recursive: true });
const work = mkdtempSync(resolve("node_modules/.cache/probe-"));
let site: Awaited<ReturnType<typeof startBrokenSite>>;
const pages = new Map<string, PageResult>();
const links: RawError[] = [];

async function probe(over: Partial<ProbeConfig>, outDir: string): Promise<Record<string, unknown>[]> {
  const config: ProbeConfig = {
    origin: site.origin,
    urls: [],
    outDir,
    readOnly: true,
    allowHosts: [site.host],
    robots: parseRobots("User-agent: *\nDisallow: /secret"),
    intervalMs: 300,
    maxMs: 60_000,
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

beforeAll(async () => {
  for (const [name, text] of Object.entries(SANDBOX_FILES)) writeFileSync(join(work, name), text);
  site = await startBrokenSite();
  const paths = ["/", "/crash", "/api-page", "/image", "/logs", "/writes", "/clean", "/gone", "/private"];
  for (const line of await probe({ urls: paths.map((p) => site.origin + p) }, join(work, "a"))) {
    if (line.type === "page") pages.set((line.result as PageResult).path, line.result as PageResult);
    if (line.type === "link") links.push(line.error as RawError);
  }
}, 90_000);
afterAll(() => site.close());

describe("probe", () => {
  it("ships the current probe source", async () => {
    expect(readFileSync("shared/generated/sandboxFiles.ts", "utf8")).toBe(await render());
  });
  it("records each kind of problem", () => {
    const kind = (path: string) => pages.get(path)?.errors.map((e) => e.kind);
    expect(kind("/crash")).toEqual(["uncaught"]);
    expect(pages.get("/crash")!.errors[0]!.stack).toContain("/crash");
    expect(kind("/api-page")).toEqual(["http_error"]);
    expect(kind("/image")).toEqual(["broken_asset"]);
    expect(kind("/logs")).toEqual(["console"]);
    expect(kind("/gone")).toEqual(["document_error"]);
    expect(pages.get("/clean")!.outcome).toBe("ok");
  });
  it("takes a screenshot of pages with a problem only", () => {
    expect(existsSync(join(work, "a", pages.get("/crash")!.screenshot!))).toBe(true);
    expect(pages.get("/clean")!.screenshot).toBeUndefined();
  });
  it("finds dead links, and skips robots rules and logout links", () => {
    expect(links.map((l) => l.path)).toEqual(["/dead"]);
    expect(site.seen.some((r) => /logout|secret/.test(r.url))).toBe(false);
  });
  it("sends no write in Watch mode and does not blame the page for it", () => {
    expect(site.seen.every((r) => r.method === "GET")).toBe(true);
    expect(pages.get("/writes")).toMatchObject({ outcome: "ok", blockedWrites: 1 });
  });
  it("does not follow a redirect to a private address", () => {
    expect(pages.get("/private")!.finalUrl).not.toContain("169.254.169.254/latest");
    expect(pages.get("/private")!.outcome).toBe("skipped");
  });
  it("refuses a private host that is not allowed", async () => {
    const before = site.seen.length;
    await probe({ urls: [`${site.origin}/`], allowHosts: [] }, join(work, "b"));
    expect(site.seen.length).toBe(before);
  });
});

describe("reproduction tests", () => {
  const verdict = async (errors: RawError[]) => {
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
          ...(error.exchange ? { resourceUrl: error.exchange.url } : {}),
        }),
      ),
    );
    const { stdout } = await run(
      "npx",
      ["playwright", "test", "-c", join(work, "playwright.config.mjs"), "--trace", "off", "--workers", "3"],
      { env: { ...process.env, ANNEAL_TESTS: dir, HTTPS_PROXY: "", BASE_URL: site.origin } },
    ).catch((error: { stdout: string }) => error);
    const text = stdout.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
    return { text, assertions: text.match(/^ {4}(Error: )?.*expect\(/gm)?.length ?? 0 };
  };
  it("fail while the bug exists and pass once it is fixed", async () => {
    const errors = [...[...pages.values()].flatMap((p) => p.errors), ...links];
    expect(errors.length).toBe(6);
    const broken = await verdict(errors);
    expect(broken.text).toMatch(/6 failed/);
    // Each one failed on its own assertion, not because the test could not run.
    expect(broken.assertions).toBe(6);
    site.fix();
    expect((await verdict(errors)).text).toMatch(/6 passed/);
  }, 90_000);
});
