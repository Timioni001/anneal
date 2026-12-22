"use node";
import { createHash } from "node:crypto";
import { DaytonaGitAuthFailedError, DaytonaGitRepoNotFoundError, type Sandbox } from "@daytonaio/sdk";
import { ConvexError, v } from "convex/values";
import type { JudgeConfig, JudgeOutput } from "../../probe/judge";
import type { MutateConfig, MutateOutput } from "../../probe/mutate";
import {
  behaviourProblem,
  EVOLVE,
  energy,
  overall,
  pickOperators,
  steady,
  typical,
  wins,
  type Operator,
  type PageReport,
} from "../../shared/evolve";
import { planProduction, type ProductionPlan } from "../../shared/repoPlan";
import type { StepLevel } from "../../shared/types";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { APP_LOG, lastLine, startApp, stopApp, tail } from "./app";
import { AuditError, captureBackendError } from "./errors";
import { rewrite } from "./rewriting";
import {
  closeSandbox,
  daytonaClient,
  ensureImage,
  exec,
  execLong,
  HOME,
  openSandbox,
  RUN,
  shellQuote,
} from "./sandbox";

const REPO = `${RUN}/repo`;
const SHOTS = `${RUN}/shots`;

interface Place {
  /** Folder of the app inside the repo. */
  folder: string;
  plan: ProductionPlan;
}
const workdir = (place: Pick<Place, "folder">, repo = REPO) => (place.folder ? `${repo}/${place.folder}` : repo);

async function upload(sandbox: Sandbox, path: string, value: unknown): Promise<void> {
  await sandbox.fs.uploadFile(
    Buffer.isBuffer(value) ? value : Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
    path,
  );
}

async function judge(
  sandbox: Sandbox,
  name: string,
  config: Omit<JudgeConfig, "shots" | "out" | "maxPages" | "maxControls">,
): Promise<JudgeOutput> {
  const out = `${RUN}/${name}.json`;
  const full: JudgeConfig = {
    ...config,
    shots: SHOTS,
    out,
    maxPages: EVOLVE.pages,
    maxControls: EVOLVE.controls,
  };
  await exec(sandbox, `rm -f ${out}`);
  await upload(sandbox, `${RUN}/${name}.config.json`, full);
  const result = await execLong(sandbox, name, `node judge.mjs ${RUN}/${name}.config.json`, {
    cwd: HOME,
    seconds: 260,
  });
  if (result.exitCode !== 0) throw new AuditError(`The browser could not finish. ${lastLine(result.output)}`);
  return JSON.parse((await sandbox.fs.downloadFile(out)).toString("utf8")) as JudgeOutput;
}

/** Builds and starts whatever is in the folder now. Returns its address, or why it does not run. */
async function launch(
  sandbox: Sandbox,
  place: Place,
  repo = REPO,
): Promise<{ ok: true; url: string } | { ok: false; reason: string; detail: string }> {
  const cwd = workdir(place, repo);
  await stopApp(sandbox);
  if (place.plan.build) {
    const built = await execLong(sandbox, "build", place.plan.build, { cwd, seconds: 180, env: { CI: "1" } });
    if (built.exitCode !== 0) return { ok: false, reason: "It does not build", detail: tail(built.output, 1500) };
  }
  const url = await startApp(sandbox, place.plan.serve, 45_000, cwd);
  if (url) return { ok: true, url };
  const detail = tail((await exec(sandbox, `tail -c 3000 ${APP_LOG}`)).output, 1500);
  return { ok: false, reason: "It does not start", detail };
}

async function copyApp(sandbox: Sandbox, run: Doc<"runs">): Promise<Place & { commit: string }> {
  if (run.repo) {
    try {
      await sandbox.git.clone(run.repo.url, REPO, run.repo.branch, undefined, undefined, undefined, undefined, 1);
    } catch (error) {
      if (error instanceof DaytonaGitAuthFailedError || error instanceof DaytonaGitRepoNotFoundError)
        throw new AuditError("The repo could not be cloned. Check that the address is right and the repo is public.");
      throw error;
    }
  } else {
    const made = await execLong(sandbox, "example", `node example.mjs ${REPO}`, { cwd: HOME, seconds: 90 });
    if (made.exitCode !== 0) throw new Error(`example: ${tail(made.output)}`);
  }
  const folder = run.repo?.folder ?? "";
  const here = await exec(sandbox, `test -d ${shellQuote(workdir({ folder }))}`);
  if (here.exitCode !== 0) throw new AuditError(`The repo has no folder named ${folder}.`);
  // Nothing can push by accident once the remote is gone.
  const git = await exec(
    sandbox,
    `cd ${REPO} && (git remote remove origin; true) && git config user.email anneal@localhost && git config user.name anneal && git config commit.gpgsign false && git tag -f origin-version && git rev-parse HEAD`,
  );
  const commit = git.output.trim().split("\n").pop()!;
  const cwd = workdir({ folder });
  const files = (
    await exec(sandbox, `cd ${shellQuote(cwd)} && git ls-files | grep -E '^([^/]+|[^/]+/index\\.html)$' | head -n 500`)
  ).output
    .split("\n")
    .filter(Boolean);
  const manifest = files.includes("package.json")
    ? (await exec(sandbox, `cat ${shellQuote(`${cwd}/package.json`)}`)).output
    : null;
  const planned = planProduction(files, manifest, `${HOME}/staticServer.mjs`);
  if (!planned.ok) throw new AuditError(`${planned.reason} Anneal cannot run this app.`);
  if (planned.plan.install) {
    const installed = await execLong(sandbox, "install", planned.plan.install, {
      cwd,
      seconds: 240,
      env: { CI: "1" },
    });
    if (installed.exitCode !== 0)
      throw new AuditError(`The app's dependencies did not install. ${lastLine(installed.output)}`);
  }
  return { folder, plan: planned.plan, commit };
}

const runTests = async (sandbox: Sandbox, place: Place, repo = REPO) =>
  place.plan.test
    ? await execLong(sandbox, "own-tests", place.plan.test, {
        cwd: workdir(place, repo),
        seconds: 90,
        env: { CI: "1" },
      })
    : null;

const logger =
  (ctx: ActionCtx, runId: Id<"runs">) =>
  (message: string, level: StepLevel = "info") =>
    ctx.runMutation(internal.evolution.log, { runId, message, level });

async function storeJson(ctx: ActionCtx, value: unknown): Promise<Id<"_storage">> {
  return await ctx.storage.store(new Blob([JSON.stringify(value)], { type: "application/json" }));
}
async function readJson<T>(ctx: ActionCtx, id: Id<"_storage">): Promise<T> {
  const blob = await ctx.storage.get(id);
  if (!blob) throw new Error("a stored file is gone");
  return JSON.parse(await blob.text()) as T;
}

/** Makes sure the browser image exists, so the machines do not all try to build it. */
export const warmUp = internalAction({
  args: { runId: v.id("runs") },
  returns: v.null(),
  handler: async (ctx, { runId }) => {
    try {
      await ensureImage((message) => logger(ctx, runId)(message));
    } catch (error) {
      const known = error instanceof AuditError;
      if (!known) await captureBackendError(error, "evolve-image", runId);
      const message = known ? error.message : "The browser image could not be built. Try again in a few minutes.";
      await ctx.runMutation(internal.evolution.fail, { runId, message });
      throw new ConvexError({ code: "run_failed", message });
    }
    return null;
  },
});

/** Starts one machine with the original app on it. */
export const prepare = internalAction({
  args: { runId: v.id("runs"), machine: v.number() },
  returns: v.null(),
  handler: async (ctx, { runId, machine }) => {
    const log = logger(ctx, runId);
    let sandboxId: string | undefined;
    try {
      const { run } = await ctx.runQuery(internal.evolution.load, { runId });
      const sandbox = await openSandbox(ctx, { runId }, "evolve", (message) => log(message));
      sandboxId = sandbox.id;
      if (machine === 0) await log(run.repo ? `Copying ${run.name}` : "Making the example shop");
      const place = await copyApp(sandbox, run);
      const tests = await runTests(sandbox, place);
      await ctx.runMutation(internal.evolution.addMachine, {
        runId,
        machine,
        sandboxId: sandbox.id,
        place: { folder: place.folder, ...place.plan },
        commit: place.commit,
        tests: tests === null ? "none" : tests.exitCode === 0 ? "pass" : "fail",
      });
    } catch (error) {
      const known = error instanceof AuditError;
      if (!known) await captureBackendError(error, "evolve-prepare", runId);
      if (sandboxId) await closeSandbox(ctx, sandboxId);
      await ctx.runMutation(internal.evolution.machineFailed, {
        runId,
        machine,
        reason: known ? error.message : "It did not start.",
      });
    }
    return null;
  },
});

/** Measures the original on every machine, because no two machines are equally fast. */
export const measure = internalAction({
  args: { machineId: v.id("machines") },
  returns: v.null(),
  handler: async (ctx, { machineId }) => {
    const {
      runId,
      sandboxId,
      place: saved,
      machine,
    } = await ctx.runQuery(internal.evolution.loadMachine, { machineId });
    const { folder, ...plan } = saved;
    try {
      const sandbox = await daytonaClient().get(sandboxId);
      const started = await launch(sandbox, { folder, plan });
      if (!started.ok)
        throw new AuditError(`The app does not work as it is. ${started.reason}. ${lastLine(started.detail)}`);
      // Looked at twice, so whatever changes by itself is not held against a new version.
      const base = { baseUrl: started.url, samples: EVOLVE.samples, film: false, behaviour: true };
      const first = await judge(sandbox, "first", { ...base, paths: [] });
      const status = first.pages[0]!.behaviour.status;
      if (status >= 400)
        throw new AuditError(`The home page of the copy answers ${status}, so there is nothing to measure.`);
      const second = await judge(sandbox, "second", { ...base, paths: first.pages.map((page) => page.path) });
      const pages: PageReport[] = first.pages.map((page, index) => ({
        ...page,
        behaviour: steady(page.behaviour, second.pages[index]!.behaviour),
        samples: [...page.samples, ...second.pages[index]!.samples],
      }));
      const count = (of: (page: PageReport) => number) => pages.reduce((sum, page) => sum + of(page), 0);
      await ctx.runMutation(internal.evolution.saveMeasure, {
        machineId,
        speed: overall(pages),
        noise: Math.min(0.15, Math.abs(energy(overall(second.pages), overall(first.pages)))),
        reportId: await storeJson(ctx, pages),
        guards: {
          pages: pages.length,
          texts: count((page) => page.behaviour.lines.length),
          links: count((page) => page.behaviour.links.length),
          buttons: count((page) => Object.keys(page.behaviour.controls).length),
        },
      });
    } catch (error) {
      const known = error instanceof AuditError;
      if (!known) await captureBackendError(error, "evolve-measure", runId);
      await closeSandbox(ctx, sandboxId);
      await ctx.runMutation(internal.evolution.machineFailed, {
        runId,
        machine,
        reason: known ? error.message : "The machine stopped working.",
      });
    }
    return null;
  },
});

type Made = { ok: true; operator: Operator; title: string; explanation?: string } | { ok: false; reason: string };

/** Tries the operators in order until one of them changes something. */
async function change(
  ctx: ActionCtx,
  sandbox: Sandbox,
  place: Place,
  run: Doc<"runs">,
  version: Doc<"versions">,
  partner: Doc<"versions"> | null,
  pages: PageReport[],
): Promise<Made> {
  const history = await ctx.runQuery(internal.evolution.lineage, { versionId: version._id });
  const canRewrite = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const operators = pickOperators(
    { rewrite: canRewrite, partner: partner !== null, generation: version.generation, tried: history.tried },
    Math.random,
  );
  const heat = version.temperature / EVOLVE.startTemperature;
  let reason = "There was nothing left to change";
  for (const operator of operators) {
    if (operator === "cross") {
      const blob = partner?.patchId ? await ctx.storage.get(partner.patchId) : null;
      if (!blob) continue;
      await upload(sandbox, `${RUN}/partner.patch`, Buffer.from(await blob.arrayBuffer()));
      const merged = await exec(
        sandbox,
        `cd ${REPO} && git branch -f mine && git checkout -q -f --detach origin-version && git apply --binary --index ${RUN}/partner.patch && git commit -qm partner && git branch -f theirs && git checkout -q -f --detach mine && git merge -q --no-edit -X ours -m cross theirs`,
      );
      if (merged.exitCode !== 0) {
        await exec(sandbox, `cd ${REPO} && (git merge --abort; git checkout -q -f --detach mine)`);
        reason = "The two versions changed the same lines";
        continue;
      }
      if (!(await exec(sandbox, `cd ${REPO} && git diff --quiet mine HEAD`)).exitCode) continue;
      return {
        ok: true,
        operator,
        title: `Added from another version: ${partner!.title.replace("Added from another version: ", "")}`,
      };
    }
    if (operator === "rewrite") {
      await ctx.runMutation(internal.evolution.describe, {
        versionId: version._id,
        operator,
        title: "Writing a change to the code",
      });
      const written = await rewrite(ctx, sandbox, {
        run,
        folder: place.folder,
        heat,
        pages,
        attempts: history.attempts,
      });
      if (written.ok) return { ok: true, operator, title: written.title, explanation: written.explanation };
      reason = written.reason;
      continue;
    }
    const config: MutateConfig = { operator, heat, images: pages.flatMap((page) => page.images) };
    await upload(sandbox, `${RUN}/mutate.config.json`, config);
    const result = await execLong(sandbox, "mutate", `node ${HOME}/mutate.mjs ${RUN}/mutate.config.json`, {
      cwd: workdir(place),
      seconds: 120,
    });
    const text = /@@(\{.*\})\s*$/.exec(result.output)?.[1];
    if (result.exitCode !== 0 || !text) throw new Error(`mutate ${operator}: ${tail(result.output)}`);
    const made = JSON.parse(text) as MutateOutput;
    if (made.changed.length > 0) return { ok: true, operator, title: made.title };
  }
  return { ok: false, reason };
}

async function open(ctx: ActionCtx, versionId: Id<"versions">) {
  const loaded = await ctx.runQuery(internal.evolution.loadVersion, { versionId });
  const { folder, ...plan } = loaded.machine.place;
  const place: Place = { folder, plan };
  return {
    ...loaded,
    place,
    sandbox: await daytonaClient().get(loaded.machine.sandboxId),
    pages: await readJson<PageReport[]>(ctx, loaded.measured.reportId),
  };
}

async function guarded(
  ctx: ActionCtx,
  versionId: Id<"versions">,
  work: () => Promise<Ending | null>,
): Promise<boolean> {
  let ending: Ending | null;
  try {
    ending = await work();
  } catch (error) {
    const known = error instanceof AuditError;
    if (!known) await captureBackendError(error, "evolve", versionId);
    ending = { status: "died", reason: known ? error.message : "The machine stopped working" };
  }
  if (ending) await ctx.runMutation(internal.evolution.settle, { versionId, result: ending });
  return ending === null;
}
type Ending = { status: "died" | "empty"; reason: string };

/** Makes one new version on its machine. Returns whether there is something to judge. */
export const mutate = internalAction({
  args: { versionId: v.id("versions") },
  returns: v.boolean(),
  handler: (ctx, { versionId }): Promise<boolean> =>
    guarded(ctx, versionId, async () => {
      const { run, version, parent, partner, place, sandbox, pages } = await open(ctx, versionId);
      await stopApp(sandbox);
      let ready = `cd ${REPO} && git checkout -q -f --detach origin-version && git clean -qfd`;
      if (parent.patchId) {
        const patch = await ctx.storage.get(parent.patchId);
        if (!patch) throw new Error("the parent's patch is gone");
        await upload(sandbox, `${RUN}/parent.patch`, Buffer.from(await patch.arrayBuffer()));
        ready += ` && git apply --binary --index ${RUN}/parent.patch && git commit -qm parent`;
      }
      const checkout = await exec(sandbox, ready);
      if (checkout.exitCode !== 0) throw new Error(`checkout: ${tail(checkout.output)}`);

      const made = await change(ctx, sandbox, place, run, version, partner, pages);
      if (!made.ok) return { status: "empty", reason: made.reason };
      await ctx.runMutation(internal.evolution.describe, {
        versionId,
        operator: made.operator,
        title: made.title,
        ...(made.explanation ? { explanation: made.explanation } : {}),
      });
      const saved = await exec(
        sandbox,
        `cd ${REPO} && git add -A && (git diff --cached --quiet || git commit -qm version) && git diff --binary origin-version HEAD > ${RUN}/version.patch && git diff origin-version HEAD | head -c 60000 > ${RUN}/version.diff && stat -c %s ${RUN}/version.patch`,
      );
      const size = Number(saved.output.trim().split("\n").pop());
      if (saved.exitCode !== 0 || !size) return { status: "empty", reason: "The change came to nothing" };
      if (size > EVOLVE.maxPatchBytes) return { status: "died", reason: "The patch is too large" };
      return null;
    }),
});

/** Finds out whether the new version on this machine deserves to live. */
export const evaluate = internalAction({
  args: { versionId: v.id("versions") },
  returns: v.null(),
  handler: async (ctx, { versionId }) => {
    await guarded(ctx, versionId, async () => {
      const { machine, measured, place, sandbox, pages } = await open(ctx, versionId);
      const base = pages.map((page) => page.behaviour);
      const started = await launch(sandbox, place);
      if (!started.ok) return { status: "died", reason: started.reason };
      const report = await judge(sandbox, "version", {
        baseUrl: started.url,
        paths: base.map((page) => page.path),
        samples: EVOLVE.samples,
        behaviour: true,
        film: false,
      });
      const problem = behaviourProblem(
        base,
        report.pages.map((page) => page.behaviour),
      );
      if (problem) return { status: "died", reason: problem };
      if (machine.tests === "pass" && (await runTests(sandbox, place))?.exitCode !== 0)
        return { status: "died", reason: "The app's own tests fail" };

      const store = async (name: string) =>
        ctx.storage.store(
          new Blob([new Uint8Array(await sandbox.fs.downloadFile(`${RUN}/${name}`))], { type: "text/plain" }),
        );
      const speed = overall(report.pages);
      await ctx.runMutation(internal.evolution.settle, {
        versionId,
        result: {
          status: "judged",
          speed,
          // Each version is held against the original on its own machine.
          energy: energy(speed, measured.speed),
          patchId: await store("version.patch"),
          diffId: await store("version.diff"),
        },
      });
      return null;
    });
    return null;
  },
});

const WINNER = `${RUN}/winner`;

/** Puts the original and the winner next to each other on a machine neither has run on. */
export const openArena = internalAction({
  args: { runId: v.id("runs") },
  returns: v.boolean(),
  handler: async (ctx, { runId }): Promise<boolean> => {
    const { run, best } = await ctx.runQuery(internal.evolution.load, { runId });
    if (!best?.patchId) return false;
    return await racing(ctx, runId, async () => {
      const log = logger(ctx, runId);
      const sandbox = await openSandbox(ctx, { runId }, "prove", (message) => log(message));
      const { commit, folder, plan } = await copyApp(sandbox, run);
      if (commit !== run.commit)
        throw new AuditError("The repo changed during the run, so the result could not be proved. Start again.");
      const patch = await ctx.storage.get(best.patchId!);
      await upload(sandbox, `${RUN}/winner.patch`, Buffer.from(await patch!.arrayBuffer()));
      const copied = await exec(
        sandbox,
        `cp -a ${REPO} ${WINNER} && cd ${WINNER} && git reset -q --hard && git apply --binary --index ${RUN}/winner.patch && git commit -qm winner`,
        120,
      );
      if (copied.exitCode !== 0) throw new Error(`winner: ${tail(copied.output)}`);
      await ctx.runMutation(internal.evolution.saveArena, {
        runId,
        arena: { sandboxId: sandbox.id, place: { folder, ...plan } },
      });
    });
  },
});

async function racing(ctx: ActionCtx, runId: Id<"runs">, work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    const known = error instanceof AuditError;
    if (!known) await captureBackendError(error, "evolve-prove", runId);
    await logger(ctx, runId)(known ? error.message : "The final race did not finish.", "error");
    return false;
  }
}

/** Original, winner, winner, original. A machine that slows down over time then favours neither. */
export const race = internalAction({
  args: { runId: v.id("runs"), turn: v.number() },
  returns: v.boolean(),
  handler: (ctx, { runId, turn }): Promise<boolean> =>
    racing(ctx, runId, async () => {
      const { run } = await ctx.runQuery(internal.evolution.load, { runId });
      const { folder, ...plan } = run.arena!.place;
      const sandbox = await daytonaClient().get(run.arena!.sandboxId);
      const isWinner = turn === 1 || turn === 2;
      const first = turn < 2;
      // Each one is built the first time it runs.
      const place: Place = { folder, plan: first ? plan : { ...plan, build: null } };
      const started = await launch(sandbox, place, isWinner ? WINNER : REPO);
      if (!started.ok)
        throw new AuditError(
          `${isWinner ? "The winner" : "The original"} did not run in the final race. ${started.reason}.`,
        );
      const paths = turn === 0 ? [] : (await readJson<JudgeOutput>(ctx, run.turns![0]!)).pages.map((page) => page.path);
      const output = await judge(sandbox, `race${turn}`, {
        baseUrl: started.url,
        paths,
        samples: EVOLVE.proofSamples,
        behaviour: first,
        film: first,
      });
      await ctx.runMutation(internal.evolution.saveTurn, { runId, turnId: await storeJson(ctx, output) });
    }),
});

export const verdict = internalAction({
  args: { runId: v.id("runs") },
  returns: v.boolean(),
  handler: (ctx, { runId }): Promise<boolean> =>
    racing(ctx, runId, async () => {
      const { run, best } = await ctx.runQuery(internal.evolution.load, { runId });
      const [a, b, c, d] = (await Promise.all(run.turns!.map((id) => readJson<JudgeOutput>(ctx, id)))) as [
        JudgeOutput,
        JudgeOutput,
        JudgeOutput,
        JudgeOutput,
      ];
      const { folder, ...plan } = run.arena!.place;
      const sandbox = await daytonaClient().get(run.arena!.sandboxId);
      const tests = await runTests(sandbox, { folder, plan }, WINNER);
      const join = (one: JudgeOutput, two: JudgeOutput): PageReport[] =>
        one.pages.map((page, index) => ({ ...page, samples: [...page.samples, ...two.pages[index]!.samples] }));
      const [before, after] = [join(a, d), join(b, c)];
      const lcp = (page: PageReport) => page.samples.map((sample) => sample.lcp);
      const duels = before.map((page, index) => wins(lcp(page), lcp(after[index]!)));
      const patch = Buffer.from(await (await ctx.storage.get(best!.patchId!))!.arrayBuffer());
      const ownTests = tests === null ? "none" : tests.exitCode === 0 ? "pass" : "fail";
      await ctx.runMutation(internal.evolution.saveProof, {
        runId,
        proof: {
          before: overall(before),
          after: overall(after),
          pages: before.map((page, index) => ({
            path: page.path,
            before: typical(page.samples),
            after: typical(after[index]!.samples),
          })),
          energy: energy(overall(after), overall(before)),
          won: duels.reduce((sum, duel) => sum + duel.won, 0),
          of: duels.reduce((sum, duel) => sum + duel.of, 0),
          loads: [...before, ...after].reduce((sum, page) => sum + page.samples.length, 0),
          problem:
            behaviourProblem(
              a.pages.map((page) => page.behaviour),
              b.pages.map((page) => page.behaviour),
            ) ?? (run.tests === "pass" && ownTests !== "pass" ? "The app's own tests fail" : null),
          tests: ownTests,
          patchSha256: createHash("sha256").update(patch).digest("hex"),
          patchBytes: patch.length,
        },
        filmBeforeId: await storeJson(ctx, a.film),
        filmAfterId: await storeJson(ctx, b.film),
      });
    }),
});

/** Gives the machines back. Runs before the final race, which needs the room, and again when the run ends. */
export const release = internalAction({
  args: { runId: v.id("runs") },
  returns: v.null(),
  handler: async (ctx, { runId }) => {
    const ids = await ctx.runQuery(internal.pipeline.liveSandboxes, { runId });
    await Promise.all(ids.map((id) => closeSandbox(ctx, id)));
    return null;
  },
});
