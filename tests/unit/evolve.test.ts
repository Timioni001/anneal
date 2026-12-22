import { describe, expect, it } from "vitest";
import {
  behaviourProblem,
  decide,
  energy,
  EVOLVE,
  gainOf,
  overall,
  pickOperators,
  steady,
  temperatureAt,
  typical,
  wins,
  type PageBehaviour,
  type PageReport,
  type Speed,
} from "../../shared/evolve";
import { planProduction } from "../../shared/repoPlan";
import { checkRepoPlace } from "../../shared/urlSafety";

const base: Speed = { fcp: 1000, lcp: 4000, blocked: 300, bytes: 800_000 };
const page = (over: Partial<PageBehaviour> = {}): PageBehaviour => ({
  path: "/",
  status: 200,
  title: "Shop",
  lines: ["Mugs", "Made by hand"],
  links: ["/about"],
  controls: { Add: "works", Save: "held", Odd: "dead" },
  errors: ["Error: known"],
  visual: 0,
  ...over,
});

describe("energy", () => {
  it("is zero for the original, below zero for faster and above for slower", () => {
    expect(energy(base, base)).toBe(0);
    expect(energy({ ...base, lcp: 1000 }, base)).toBeLessThan(0);
    expect(energy({ ...base, bytes: 2_000_000 }, base)).toBeGreaterThan(0);
  });
  it("treats halving and doubling as the same distance", () => {
    const twice = { fcp: 1100, lcp: 1100, blocked: 1100, bytes: 1_020_000 };
    const once = { fcp: 500, lcp: 500, blocked: 500, bytes: 500_000 };
    expect(energy(twice, once)).toBeCloseTo(-energy(once, twice));
    expect(gainOf(energy(once, twice))).toBeCloseTo(0.5, 1);
  });
  it("does not make much of a few milliseconds", () => {
    expect(Math.abs(energy({ ...base, blocked: 0 }, { ...base, blocked: 4 }))).toBeLessThan(EVOLVE.minGain);
  });
  it("uses the median load, so one slow load changes nothing", () => {
    expect(typical([base, base, { ...base, lcp: 60_000 }]).lcp).toBe(4000);
    const report = (lcp: number) => ({ samples: [{ ...base, lcp }] }) as PageReport;
    expect(overall([report(1000), report(3000)]).lcp).toBe(2000);
  });
});

describe("cooling", () => {
  it("gets colder every generation and ends at zero", () => {
    const all = Array.from({ length: EVOLVE.generations }, (_, i) => temperatureAt(i + 1, EVOLVE.generations));
    expect(all[0]).toBe(EVOLVE.startTemperature);
    expect(all.at(-1)).toBe(0);
    expect(all.every((value, i) => i === 0 || value < all[i - 1]!)).toBe(true);
  });
  it("lets a slightly worse version live while hot, and never when cold", () => {
    expect(decide(0.02, 0.12, 0, 0.1)).toBe("wandered");
    expect(decide(0.9, 0.12, 0, 0.1)).toBe("rejected");
    expect(decide(0.001, 0, 0, 0)).toBe("rejected");
  });
  it("calls nothing better that the measuring error could explain", () => {
    expect(decide(-0.05, 0, 0.02, 0.5)).toBe("better");
    expect(decide(-0.05, 0, 0.08, 0.5)).toBe("rejected");
  });
});

describe("behaviour", () => {
  it("accepts the same app", () => {
    expect(behaviourProblem([page()], [page()])).toBeNull();
    expect(behaviourProblem([page()], [page({ controls: { Add: "held", Save: "works" }, errors: [] })])).toBeNull();
  });
  it.each([
    [page({ path: "/other" }), "no longer opens"],
    [page({ status: 500 }), "answers 500"],
    [page({ title: "" }), "title"],
    [page({ lines: ["Mugs"] }), "Made by hand"],
    [page({ links: [] }), "/about"],
    [page({ controls: { Add: "dead", Save: "held" } }), "“Add”"],
    [page({ controls: { Save: "held" } }), "“Add”"],
    [page({ errors: ["Error: known", "Error: new"] }), "Error: new"],
    [page({ visual: 0.2 }), "looks different"],
  ])("notices what is off (%#)", (now, words) => {
    expect(behaviourProblem([page()], [now])).toContain(words);
  });
  it("does not hold a clock against anyone", () => {
    const kept = steady(page({ lines: ["Mugs", "12:01"] }), page({ lines: ["Mugs", "12:02"], visual: 0.05 }));
    expect(kept.lines).toEqual(["Mugs"]);
    expect(behaviourProblem([kept], [page({ lines: ["Mugs", "12:09"], visual: 0.07 })])).toBeNull();
  });
});

describe("choosing a change", () => {
  const pick = (over: Partial<Parameters<typeof pickOperators>[0]>) =>
    pickOperators({ rewrite: true, partner: true, generation: 3, tried: [], ...over }, Math.random);
  it("offers a rewrite only with a model, and crossing only with a partner", () => {
    expect(pick({})).toHaveLength(7);
    expect(pick({ rewrite: false })).not.toContain("rewrite");
    expect(pick({ partner: false })).not.toContain("cross");
  });
  it("prefers what was not tried", () => {
    let first = 0;
    for (let i = 0; i < 400; i++)
      if (pick({ rewrite: false, partner: false, tried: ["images"] })[0] === "images") first++;
    expect(first).toBeLessThan(40);
  });
});

it("counts how often the new version won", () => {
  expect(wins([4, 5], [1, 4])).toEqual({ won: 3, of: 4 });
});

describe("production plan", () => {
  const plan = (files: string[], scripts?: Record<string, string>) =>
    planProduction(files, scripts ? JSON.stringify({ scripts }) : null, "/s.mjs");
  it("never measures a dev server", () => {
    const cra = plan(["package.json"], { start: "react-scripts start", build: "react-scripts build" });
    expect(cra).toMatchObject({ ok: true, plan: { build: "npm run build", serve: expect.stringContaining("--app") } });
    expect(plan(["package.json"], { dev: "vite" }).ok).toBe(false);
  });
  it("builds and starts what has both", () => {
    expect(plan(["package.json"], { dev: "next dev", build: "next build", start: "next start" })).toMatchObject({
      plan: { build: "npm run build", serve: "NODE_ENV=production npm run start" },
    });
    expect(plan(["package.json", "pnpm-lock.yaml"], { build: "vite build", preview: "vite preview" })).toMatchObject({
      plan: { serve: expect.stringMatching(/--app; done; exec npx -y pnpm@10 run preview$/) },
    });
  });
  it("serves plain HTML", () => {
    expect(plan(["index.html"])).toMatchObject({ plan: { install: null, build: null, serve: "node /s.mjs ./" } });
    expect(plan(["README.md"]).ok).toBe(false);
  });
});

describe("repo address", () => {
  it("takes a repo, a branch and a folder", () => {
    expect(checkRepoPlace("github.com/a/b")).toMatchObject({ ok: true, url: "https://github.com/a/b", name: "a/b" });
    expect(checkRepoPlace("https://github.com/a/b/tree/main/apps/web/")).toMatchObject({
      branch: "main",
      folder: "apps/web",
      name: "a/b/apps/web",
    });
  });
  it.each([
    "https://github.com/a/b/tree/main/../../etc",
    "https://github.com/a/b/tree/--upload-pack=x",
    "https://github.com/a/b/tree/main/$(id)",
    "https://github.com/a/b/issues",
    "https://gitlab.com/a/b",
    "http://github.com/a/b",
  ])("refuses %s", (url) => {
    expect(checkRepoPlace(url).ok).toBe(false);
  });
});
