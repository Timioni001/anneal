import rateLimiter from "@convex-dev/rate-limiter/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import type { Speed } from "../../shared/evolve";

const modules = import.meta.glob(["../../convex/**/*.ts", "!../../convex/node/**"]);
const ME = "client-aaaaaaaaaaaaaaaaaaaa";
const OTHER = "client-bbbbbbbbbbbbbbbbbbbb";
const SLOW: Speed = { fcp: 1000, lcp: 4000, blocked: 300, bytes: 800_000 };
const FAST: Speed = { fcp: 400, lcp: 700, blocked: 50, bytes: 100_000 };
const PLACE = { folder: "", install: null, build: null, serve: "npm start", test: null };

function setup() {
  const t = convexTest(schema, modules);
  workflow.register(t);
  rateLimiter.register(t);
  return t;
}
type T = ReturnType<typeof setup>;
beforeEach(() => void vi.useFakeTimers());

const file = (t: T) => t.run(async (ctx) => await ctx.storage.store(new Blob(["x"])));
const runOf = async (t: T, shareSlug: string) => (await t.query(api.evolution.getRun, { shareSlug }))!;

/** A run whose machines have measured the original. */
async function heated(t: T, machines = 2): Promise<{ runId: Id<"runs">; shareSlug: string }> {
  const { shareSlug } = await t.mutation(api.evolution.startRun, { clientId: ME });
  const { run } = await runOf(t, shareSlug);
  const runId = run._id;
  for (let machine = 0; machine < machines; machine++)
    await t.mutation(internal.evolution.addMachine, {
      runId,
      machine,
      sandboxId: `sandbox-${machine}`,
      place: PLACE,
      commit: "abc",
      tests: "none",
    });
  for (const machineId of await t.query(internal.evolution.machineIds, { runId }))
    await t.mutation(internal.evolution.saveMeasure, {
      machineId,
      speed: SLOW,
      noise: 0.01,
      reportId: await file(t),
      guards: { pages: 1, texts: 2, links: 1, buttons: 3 },
    });
  expect(await t.mutation(internal.evolution.ignite, { runId })).toBe(true);
  return { runId, shareSlug };
}
const judged = async (t: T, versionId: Id<"versions">, speed: Speed, energy: number) =>
  t.mutation(internal.evolution.settle, {
    versionId,
    result: { status: "judged", speed, energy, patchId: await file(t), diffId: await file(t) },
  });

describe("starting", () => {
  it("runs one app at a time and tells the rest their place", async () => {
    const t = setup();
    const first = await t.mutation(api.evolution.startRun, { clientId: ME });
    const second = await t.mutation(api.evolution.startRun, { clientId: OTHER, repo: "github.com/a/b" });
    expect((await runOf(t, first.shareSlug)).run.status).toBe("preparing");
    expect(await runOf(t, second.shareSlug)).toMatchObject({ waiting: 1, run: { status: "queued", name: "a/b" } });
    // Pressing the button twice opens the same run.
    expect(await t.mutation(api.evolution.startRun, { clientId: ME })).toEqual(first);
  });
  it("refuses anything but a GitHub repo", async () => {
    const t = setup();
    for (const repo of ["https://example.com/a/b", "https://github.com/a/b/tree/main/../x", ""])
      await expect(t.mutation(api.evolution.startRun, { clientId: ME, repo })).rejects.toThrow();
  });
  it("never shows who started a run", async () => {
    const t = setup();
    const { shareSlug } = await heated(t);
    const text = JSON.stringify([await runOf(t, shareSlug), await t.query(api.evolution.listRuns, { clientId: ME })]);
    expect(text).not.toContain(ME);
    expect(text).not.toContain("sandbox-");
    expect(await t.query(api.evolution.listRuns, { clientId: OTHER })).toEqual([]);
  });
  it("lets a lost run go, so the next one can start", async () => {
    const t = setup();
    const { runId } = await heated(t);
    const next = await t.mutation(api.evolution.startRun, { clientId: OTHER });
    await t.mutation(internal.evolution.watchdog, {});
    expect((await runOf(t, next.shareSlug)).run.status).toBe("queued");
    await t.run((ctx) => ctx.db.patch("runs", runId, { beganAt: Date.now() - 2 * 3_600_000, workflowId: undefined }));
    await t.mutation(internal.evolution.watchdog, {});
    expect((await runOf(t, next.shareSlug)).run.status).toBe("preparing");
  });
});

describe("evolving", () => {
  it("keeps what is faster, drops what broke, and spreads the best version", async () => {
    const t = setup();
    const { runId, shareSlug } = await heated(t);
    const [one, two] = await t.mutation(internal.evolution.breed, { runId, generation: 1 });
    await t.mutation(internal.evolution.describe, { versionId: one!, operator: "images", title: "Shrank images" });
    await judged(t, one!, FAST, -1);
    await t.mutation(internal.evolution.settle, {
      versionId: two!,
      result: { status: "died", reason: "It does not build" },
    });
    // A result that comes in late changes nothing.
    await judged(t, two!, FAST, -5);
    const { run, versions } = await runOf(t, shareSlug);
    expect(run).toMatchObject({ bestId: one, bestEnergy: -1, bestSpeed: FAST });
    expect(versions.map((version) => version.status)).toEqual(["better", "better", "died"]);

    const next = await t.mutation(internal.evolution.breed, { runId, generation: 2 });
    for (const versionId of next)
      expect((await t.query(internal.evolution.loadVersion, { versionId })).parent._id).toBe(one);
    const { tried, attempts } = await t.query(internal.evolution.lineage, { versionId: next[0]! });
    expect(tried).toEqual(["images"]);
    expect(attempts[0]).toContain("Already in this version");
  });
  it("offers another machine's version to cross with", async () => {
    const t = setup();
    const { runId } = await heated(t);
    const [one, two] = await t.mutation(internal.evolution.breed, { runId, generation: 1 });
    await judged(t, one!, FAST, -0.5);
    await judged(t, two!, FAST, -0.5);
    const [three] = await t.mutation(internal.evolution.breed, { runId, generation: 2 });
    const loaded = await t.query(internal.evolution.loadVersion, { versionId: three! });
    expect([loaded.parent._id, loaded.partner?._id]).toEqual([one, two]);
  });
  it("keeps nothing slower once it is cold", async () => {
    const t = setup();
    const { runId, shareSlug } = await heated(t, 1);
    const [last] = await t.mutation(internal.evolution.breed, { runId, generation: 5 });
    await judged(t, last!, SLOW, 0);
    const { run, versions } = await runOf(t, shareSlug);
    expect(versions.at(-1)?.status).toBe("rejected");
    expect(run.bestId).toBeNull();
    expect(await t.mutation(internal.evolution.startProof, { runId })).toBe(false);
    await t.mutation(internal.evolution.finish, { runId });
    expect((await runOf(t, shareSlug)).run.status).toBe("done");
  });
  it("stops with the reason when no machine can run the app", async () => {
    const t = setup();
    const { shareSlug } = await t.mutation(api.evolution.startRun, { clientId: ME });
    const { run } = await runOf(t, shareSlug);
    await t.mutation(internal.evolution.machineFailed, {
      runId: run._id,
      machine: 0,
      reason: "It has no build script.",
    });
    expect(await t.mutation(internal.evolution.ignite, { runId: run._id })).toBe(false);
    expect((await runOf(t, shareSlug)).run).toMatchObject({ status: "failed", error: "It has no build script." });
  });
  it("counts tokens against the run and the day", async () => {
    const t = setup();
    const { runId } = await heated(t);
    const before = await t.query(internal.evolution.tokenBudget, { runId });
    await t.mutation(internal.evolution.addTokens, { runId, tokens: before });
    expect(await t.query(internal.evolution.tokenBudget, { runId })).toBe(0);
  });
});
