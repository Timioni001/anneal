import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { JudgeConfig, JudgeOutput } from "../../probe/judge";
import type { MutateOutput } from "../../probe/mutate";
import { behaviourProblem, energy, overall, type Operator } from "../../shared/evolve";
import { SANDBOX_FILES } from "../../shared/generated/sandboxFiles";

/** The example shop on a machine of its own, judged and changed by the same files that ship to Daytona. */
const home = mkdtempSync(join(tmpdir(), "anneal-judge-"));
const repo = join(home, "repo");
const PORT = 3177;
let server: ChildProcess;
let base: JudgeOutput;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
const run = (script: string, config: unknown, cwd = home): Promise<string> => {
  const file = join(home, `${script}-${Math.random()}.json`);
  writeFileSync(file, JSON.stringify(config));
  return new Promise((done, fail) => {
    const child = spawn("node", [join(home, script), file], { cwd });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("exit", (code) => (code === 0 ? done(output) : fail(new Error(output))));
  });
};
async function judge(over: Partial<JudgeConfig> = {}): Promise<JudgeOutput> {
  const out = join(home, "out.json");
  await run("judge.mjs", {
    baseUrl: `http://localhost:${PORT}`,
    paths: ["/about"],
    maxPages: 3,
    maxControls: 4,
    samples: 1,
    behaviour: true,
    film: false,
    shots: join(home, "shots"),
    out,
    ...over,
  } satisfies JudgeConfig);
  return JSON.parse(readFileSync(out, "utf8")) as JudgeOutput;
}
const problem = (now: JudgeOutput) =>
  behaviourProblem(
    base.pages.filter((page) => page.path === "/about").map((page) => page.behaviour),
    now.pages.map((page) => page.behaviour),
  );
async function mutate(operator: Operator): Promise<MutateOutput> {
  const images = base.pages.flatMap((page) => page.images);
  const output = await run("mutate.mjs", { operator, heat: 1, images }, repo);
  return JSON.parse(/@@(\{.*\})\s*$/.exec(output)![1]!) as MutateOutput;
}
const edit = (file: string, from: string, to: string) => {
  const path = join(repo, file);
  const text = readFileSync(path, "utf8");
  expect(text).toContain(from);
  writeFileSync(path, text.replace(from, to));
};

beforeAll(async () => {
  symlinkSync(resolve("node_modules"), join(home, "node_modules"));
  for (const [name, text] of Object.entries(SANDBOX_FILES)) writeFileSync(join(home, name), text);
  mkdirSync(repo);
  execFileSync("node", [join(home, "example.mjs"), repo]);
  server = spawn("node", ["server.js"], { cwd: repo, env: { ...process.env, PORT: String(PORT) } });
  await new Promise((done) => server.stdout!.once("data", done));
  base = await judge({ paths: [], film: true });
}, 60_000);
afterAll(() => {
  server.kill();
  rmSync(home, { recursive: true, force: true });
});

describe("the judge", () => {
  it("finds the pages, presses the buttons and films the first load", () => {
    expect(base.pages.map((page) => page.path)).toEqual(["/", "/about"]);
    expect(base.pages[0]!.behaviour.controls).toMatchObject({ "Cart (0)": "works", "Cheapest first": "works" });
    expect(base.pages[0]!.images.find((image) => image.hero)?.src).toBe("/images/hero.jpg");
    expect(base.pages[0]!.samples[0]!.lcp).toBeGreaterThan(1500);
    expect(base.film.length).toBeGreaterThan(2);
  });
  it("sees a button that stopped working, a changed look and a missing word", async () => {
    edit("public/about.html", ".hidden = false", ".hidden = true");
    expect(problem(await judge())).toContain("Read more");
    git("checkout", "-q", ".");
    edit("public/style.css", "background: #fbf7f2", "background: #203040");
    expect(problem(await judge())).toContain("looks different");
    git("checkout", "-q", ".");
    edit("public/about.html", "eleven days", "twelve days");
    expect(problem(await judge())).toContain("eleven days");
    git("checkout", "-q", ".");
  }, 90_000);
});

describe("free changes", () => {
  it("make the app faster and nothing else", async () => {
    const made = [await mutate("images"), await mutate("lazy"), await mutate("defer"), await mutate("hero")];
    expect(made.map((change) => change.changed.length)).toEqual([8, 1, 2, 2]);
    expect(readFileSync(join(repo, "public/index.html"), "utf8")).not.toMatch(/hero\.jpg"[^>]*loading="lazy"/);
    const now = await judge();
    expect(problem(now)).toBeNull();
    const before = base.pages.filter((page) => page.path === "/about");
    expect(energy(overall(now.pages), overall(before))).toBeLessThan(-0.2);
    // The second time there is nothing left to do.
    expect((await mutate("lazy")).changed).toEqual([]);
    expect((await mutate("fonts")).changed).toEqual([]);
    git("checkout", "-q", ".");
  }, 60_000);
});
