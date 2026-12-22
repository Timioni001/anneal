import { cancel, start, vWorkflowId, WorkflowManager, type WorkflowId } from "@convex-dev/workflow";
import { vResultValidator } from "@convex-dev/workpool";
import { v, type Infer } from "convex/values";
import { decide, EVOLVE, gainOf, OPERATORS, temperatureAt, type Operator } from "../shared/evolve";
import { checkRepoPlace } from "../shared/urlSafety";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { checkClientId, randomToken, userError } from "./access";
import { enforceLimit, patchTokensLeft, spendPatchTokens } from "./limits";
import {
  vGuards,
  vLevel,
  vOperator,
  vPlace,
  vProof,
  vPublicRun,
  vPublicRunStep,
  vPublicVersion,
  vSpeed,
  vTests,
} from "./validators";

const workflow = new WorkflowManager(components.workflow);

/** One durable workflow per run. Nothing in it can leave a machine behind: onComplete always cleans up. */
export const evolveApp = workflow
  .define({ args: { runId: v.id("runs") } })
  .handler(async (step, { runId }): Promise<void> => {
    await step.runMutation(internal.evolution.begin, { runId });
    const machines = Array.from({ length: EVOLVE.machines }, (_, machine) => machine);
    // The first machine may have to build the browser image that the others start from.
    await step.runAction(internal.node.evolving.warmUp, { runId });
    await Promise.all(machines.map((machine) => step.runAction(internal.node.evolving.prepare, { runId, machine })));
    const machineIds = await step.runQuery(internal.evolution.machineIds, { runId });
    await Promise.all(machineIds.map((machineId) => step.runAction(internal.node.evolving.measure, { machineId })));
    if (!(await step.runMutation(internal.evolution.ignite, { runId }))) return;
    for (let generation = 1; generation <= EVOLVE.generations; generation++) {
      const versionIds = await step.runMutation(internal.evolution.breed, { runId, generation });
      await Promise.all(
        versionIds.map(async (versionId) => {
          try {
            if (await step.runAction(internal.node.evolving.mutate, { versionId }))
              await step.runAction(internal.node.evolving.evaluate, { versionId });
          } catch {
            // Losing one version, for example to a time limit, must not cost the others.
            await step.runMutation(internal.evolution.settle, {
              versionId,
              result: { status: "died", reason: "It took too long" },
            });
          }
        }),
      );
    }
    await step.runAction(internal.node.evolving.release, { runId });
    if (await step.runMutation(internal.evolution.startProof, { runId })) {
      let going = await step.runAction(internal.node.evolving.openArena, { runId });
      for (let turn = 0; turn < 4 && going; turn++)
        going = await step.runAction(internal.node.evolving.race, { runId, turn });
      if (going) await step.runAction(internal.node.evolving.verdict, { runId });
    }
    await step.runMutation(internal.evolution.finish, { runId });
  });

const isOver = (run: Doc<"runs">): boolean => run.status === "done" || run.status === "failed";

async function say(
  ctx: MutationCtx,
  runId: Id<"runs">,
  message: string,
  level: Infer<typeof vLevel> = "info",
): Promise<void> {
  await ctx.db.insert("runSteps", { runId, message: message.slice(0, 1000), level, at: Date.now() });
}
async function get(ctx: QueryCtx, runId: Id<"runs">): Promise<Doc<"runs">> {
  const run = await ctx.db.get("runs", runId);
  if (!run) throw new Error("run is gone");
  return run;
}
const versionsOf = (ctx: QueryCtx, runId: Id<"runs">) =>
  ctx.db
    .query("versions")
    .withIndex("by_run", (q) => q.eq("runId", runId))
    .take(200);
const machinesOf = (ctx: QueryCtx, runId: Id<"runs">) =>
  ctx.db
    .query("machines")
    .withIndex("by_run", (q) => q.eq("runId", runId))
    .take(EVOLVE.machines);

const ACTIVE = ["preparing", "evolving", "proving"] as const;

/** The machines fit one run at a time, so the others wait their turn. */
async function startNext(ctx: MutationCtx): Promise<void> {
  for (const status of ACTIVE) {
    const active = await ctx.db
      .query("runs")
      .withIndex("by_status", (q) => q.eq("status", status))
      .first();
    if (active) return;
  }
  const next = await ctx.db
    .query("runs")
    .withIndex("by_status", (q) => q.eq("status", "queued"))
    .order("asc")
    .first();
  if (!next) return;
  await ctx.db.patch("runs", next._id, { status: "preparing", beganAt: Date.now() });
  const workflowId = await start(
    ctx,
    internal.evolution.evolveApp,
    { runId: next._id },
    { onComplete: internal.evolution.onComplete, context: { runId: next._id } },
  );
  await ctx.db.patch("runs", next._id, { workflowId });
}

/** A run takes about half an hour. One that is still going after twice that will not finish. */
const TOO_LONG = 75 * 60_000;

/** Makes sure one lost run can never block the line. */
export const watchdog = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for (const status of ACTIVE) {
      const stuck = await ctx.db
        .query("runs")
        .withIndex("by_status", (q) => q.eq("status", status))
        .take(10);
      for (const run of stuck) {
        if (Date.now() - (run.beganAt ?? run.startedAt) < TOO_LONG) continue;
        await end(ctx, run, "This run took too long and was stopped.");
        if (run.workflowId) await cancel(ctx, components.workflow, run.workflowId as WorkflowId);
      }
    }
    await startNext(ctx);
    return null;
  },
});

export const startRun = mutation({
  args: { repo: v.optional(v.string()), clientId: v.string() },
  returns: v.object({ shareSlug: v.string() }),
  handler: async (ctx, { repo, clientId }) => {
    checkClientId(clientId);
    const place = repo === undefined ? null : checkRepoPlace(repo);
    if (place && !place.ok) throw userError("bad_repo", place.reason);
    const mine = await ctx.db
      .query("runs")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .order("desc")
      .first();
    if (mine && !isOver(mine)) return { shareSlug: mine.shareSlug };
    await enforceLimit(ctx, "runPerClient", clientId);
    await enforceLimit(ctx, "runsGlobal");
    const shareSlug = randomToken();
    const runId = await ctx.db.insert("runs", {
      clientId,
      name: place?.name ?? "Example shop",
      ...(place
        ? {
            repo: {
              url: place.url,
              ...(place.branch ? { branch: place.branch } : {}),
              ...(place.folder ? { folder: place.folder } : {}),
            },
          }
        : {}),
      status: "queued",
      shareSlug,
      startedAt: Date.now(),
      generation: 0,
      generations: EVOLVE.generations,
      temperature: EVOLVE.startTemperature,
      rewrites: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      llmTokensUsed: 0,
      bestEnergy: 0,
    });
    await say(ctx, runId, `Queued ${place?.name ?? "the example shop"}`);
    await startNext(ctx);
    return { shareSlug };
  },
});

export const begin = internalMutation({
  args: { runId: v.id("runs") },
  returns: v.null(),
  handler: async (ctx, { runId }) => {
    await say(ctx, runId, `Starting ${EVOLVE.machines} machines`);
    const run = await get(ctx, runId);
    if (!run.rewrites)
      await say(ctx, runId, "No model is connected, so this run uses only the changes that need none", "warn");
    return null;
  },
});

export const onComplete = internalMutation({
  args: { workflowId: vWorkflowId, result: vResultValidator, context: v.object({ runId: v.id("runs") }) },
  returns: v.null(),
  handler: async (ctx, { result, context: { runId } }) => {
    const run = await ctx.db.get("runs", runId);
    if (run && !isOver(run)) {
      await end(ctx, run, "Something went wrong on our side. Start again.");
      if (result.kind === "failed")
        await ctx.scheduler.runAfter(0, internal.node.cleanup.reportError, { message: result.error.slice(0, 2000) });
    }
    for (const id of run?.turns ?? []) await ctx.storage.delete(id);
    for (const machine of await machinesOf(ctx, runId)) {
      if (machine.measured) await ctx.storage.delete(machine.measured.reportId);
      await ctx.db.delete("machines", machine._id);
    }
    if (run?.turns) await ctx.db.patch("runs", runId, { turns: undefined });
    await ctx.scheduler.runAfter(0, internal.node.evolving.release, { runId });
    await startNext(ctx);
    return null;
  },
});

async function end(ctx: MutationCtx, run: Doc<"runs">, error: string): Promise<void> {
  await say(ctx, run._id, error, "error");
  await ctx.db.patch("runs", run._id, { status: "failed", error, finishedAt: Date.now() });
  for (const version of await versionsOf(ctx, run._id))
    if (version.status === "testing")
      await ctx.db.patch("versions", version._id, {
        status: "died",
        reason: "The run stopped",
        finishedAt: Date.now(),
      });
}

export const fail = internalMutation({
  args: { runId: v.id("runs"), message: v.string() },
  returns: v.null(),
  handler: async (ctx, { runId, message }) => {
    const run = await get(ctx, runId);
    if (!isOver(run)) await end(ctx, run, message);
    return null;
  },
});

export const log = internalMutation({
  args: { runId: v.id("runs"), message: v.string(), level: vLevel },
  returns: v.null(),
  handler: async (ctx, { runId, message, level }) => {
    await say(ctx, runId, message, level);
    return null;
  },
});

export const load = internalQuery({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }): Promise<{ run: Doc<"runs">; best: Doc<"versions"> | null }> => {
    const run = await get(ctx, runId);
    return { run, best: run.bestId ? await ctx.db.get("versions", run.bestId) : null };
  },
});

export const machineIds = internalQuery({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }): Promise<Id<"machines">[]> =>
    (await machinesOf(ctx, runId)).map((machine) => machine._id),
});

export const loadMachine = internalQuery({
  args: { machineId: v.id("machines") },
  handler: async (ctx, { machineId }): Promise<Doc<"machines">> => {
    const machine = await ctx.db.get("machines", machineId);
    if (!machine) throw new Error("machine is gone");
    return machine;
  },
});

export const addMachine = internalMutation({
  args: {
    runId: v.id("runs"),
    machine: v.number(),
    sandboxId: v.string(),
    place: vPlace,
    commit: v.string(),
    tests: vTests,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const run = await get(ctx, args.runId);
    if (run.commit && run.commit !== args.commit)
      throw userError("changed", "The repo changed while it was being copied, so this copy cannot be used.");
    await ctx.db.insert("machines", args);
    if (!run.commit) {
      await ctx.db.patch("runs", args.runId, { commit: args.commit, tests: args.tests });
      if (args.tests === "fail")
        await say(ctx, args.runId, "The app's own tests already fail, so they cannot be used as a check", "warn");
      if (args.tests === "pass") await say(ctx, args.runId, "The app's own tests pass. Every version has to pass them");
    }
    await say(ctx, args.runId, `Machine ${args.machine + 1} is ready. Measuring the original on it`);
    return null;
  },
});

export const machineFailed = internalMutation({
  args: { runId: v.id("runs"), machine: v.number(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { runId, machine, reason }) => {
    const row = (await machinesOf(ctx, runId)).find((other) => other.machine === machine);
    if (row) await ctx.db.delete("machines", row._id);
    await say(ctx, runId, `Machine ${machine + 1}: ${reason}`, "warn");
    return null;
  },
});

export const saveMeasure = internalMutation({
  args: {
    machineId: v.id("machines"),
    speed: vSpeed,
    noise: v.number(),
    reportId: v.id("_storage"),
    guards: vGuards,
  },
  returns: v.null(),
  handler: async (ctx, { machineId, guards, ...measured }) => {
    const machine = (await ctx.db.get("machines", machineId))!;
    const { runId } = machine;
    const run = await get(ctx, runId);
    let origin = (await versionsOf(ctx, runId)).find((version) => version.operator === "origin")?._id;
    if (!origin || !run.base) {
      await ctx.db.patch("runs", runId, { base: measured.speed, guards });
      origin = await ctx.db.insert("versions", {
        runId,
        machine: machine.machine,
        generation: 0,
        temperature: EVOLVE.startTemperature,
        operator: "origin",
        title: "Your app as it is",
        status: "better",
        speed: measured.speed,
        energy: 0,
        startedAt: Date.now(),
        finishedAt: Date.now(),
      });
    }
    await ctx.db.patch("machines", machineId, { measured: { ...measured, currentId: origin } });
    return null;
  },
});

/** Checks there is something to work with, and starts the heat. */
export const ignite = internalMutation({
  args: { runId: v.id("runs") },
  returns: v.boolean(),
  handler: async (ctx, { runId }) => {
    const machines = await machinesOf(ctx, runId);
    const run = await get(ctx, runId);
    if (machines.length === 0 || !run.base) {
      const last = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .order("desc")
        .take(10);
      const why = last.find((line) => line.level === "warn" && line.message.startsWith("Machine"));
      const message = why?.message.replace(/^Machine \d+: /, "") ?? "No machine could run the app.";
      await end(ctx, run, message);
      return false;
    }
    if (machines.length < EVOLVE.machines)
      await say(ctx, runId, `Going on with ${machines.length} of ${EVOLVE.machines} machines`, "warn");
    await ctx.db.patch("runs", runId, { status: "evolving" });
    await say(
      ctx,
      runId,
      `The original shows its main content after ${(run.base.lcp / 1000).toFixed(1)} s on a slow phone`,
    );
    return true;
  },
});

/** Picks a parent and a partner for every machine. */
export const breed = internalMutation({
  args: { runId: v.id("runs"), generation: v.number() },
  returns: v.array(v.id("versions")),
  handler: async (ctx, { runId, generation }) => {
    const run = await get(ctx, runId);
    const temperature = temperatureAt(generation, run.generations);
    await ctx.db.patch("runs", runId, { generation, temperature });
    const machines = (await machinesOf(ctx, runId)).filter((machine) => machine.measured);
    const heads = new Map<number, Doc<"versions">>();
    for (const machine of machines)
      heads.set(machine.machine, (await ctx.db.get("versions", machine.measured!.currentId))!);
    const best = run.bestId ? await ctx.db.get("versions", run.bestId) : null;
    await say(
      ctx,
      runId,
      generation === run.generations
        ? "Cold now. Only real gains count"
        : `Generation ${generation} of ${run.generations}`,
    );
    const ids: Id<"versions">[] = [];
    for (const machine of machines) {
      let parent = heads.get(machine.machine)!;
      // Every second generation, and in the last one, a machine that fell behind moves to the best version.
      const moves = generation % 2 === 0 || generation === run.generations;
      if (moves && best && (parent.energy ?? 0) > (best.energy ?? 0) + EVOLVE.minGain) parent = best;
      const partners = [...heads.values()].filter((head) => head._id !== parent._id && head.patchId);
      const partner = partners[Math.floor(Math.random() * partners.length)];
      if (parent._id !== machine.measured!.currentId)
        await ctx.db.patch("machines", machine._id, { measured: { ...machine.measured!, currentId: parent._id } });
      ids.push(
        await ctx.db.insert("versions", {
          runId,
          machine: machine.machine,
          generation,
          temperature,
          parentId: parent._id,
          ...(partner ? { partnerId: partner._id } : {}),
          title: "Choosing a change",
          status: "testing",
          startedAt: Date.now(),
        }),
      );
    }
    return ids;
  },
});

export const loadVersion = internalQuery({
  args: { versionId: v.id("versions") },
  handler: async (
    ctx,
    { versionId },
  ): Promise<{
    run: Doc<"runs">;
    version: Doc<"versions">;
    parent: Doc<"versions">;
    partner: Doc<"versions"> | null;
    machine: Doc<"machines">;
    measured: NonNullable<Doc<"machines">["measured"]>;
  }> => {
    const version = await ctx.db.get("versions", versionId);
    const parent = version?.parentId ? await ctx.db.get("versions", version.parentId) : null;
    const machine = version
      ? await ctx.db
          .query("machines")
          .withIndex("by_run", (q) => q.eq("runId", version.runId).eq("machine", version.machine))
          .unique()
      : null;
    if (!version || !parent || !machine?.measured) throw new Error("version, parent or machine is gone");
    return {
      run: await get(ctx, version.runId),
      version,
      parent,
      partner: version.partnerId ? await ctx.db.get("versions", version.partnerId) : null,
      machine,
      measured: machine.measured,
    };
  },
});

const KEPT: ReadonlySet<Doc<"versions">["status"]> = new Set(["better", "wandered"]);

/** What is already in a version, and what was tried on it before. */
export const lineage = internalQuery({
  args: { versionId: v.id("versions") },
  handler: async (ctx, { versionId }): Promise<{ tried: Operator[]; attempts: string[] }> => {
    const version = (await ctx.db.get("versions", versionId))!;
    const all = await versionsOf(ctx, version.runId);
    const byId = new Map(all.map((other) => [other._id, other]));
    const family = new Set<Id<"versions">>();
    const visit = (id: Id<"versions"> | undefined): void => {
      const other = id && byId.get(id);
      if (!other || family.has(other._id)) return;
      family.add(other._id);
      visit(other.parentId);
      if (other.operator === "cross") visit(other.partnerId);
    };
    visit(version.parentId);
    const tried = new Set<Operator>();
    const attempts: string[] = [];
    for (const other of all) {
      if (!other.operator || other.operator === "origin" || other.status === "testing" || other.operator === "cross")
        continue;
      const inside = family.has(other._id);
      if (inside || (other.parentId && family.has(other.parentId))) tried.add(other.operator);
      const gain =
        other.energy === undefined ? "" : `, ${Math.round(gainOf(other.energy) * 100)}% faster than the original`;
      attempts.push(
        `- ${other.title}: ${KEPT.has(other.status) ? "kept" : "not kept"}${gain}${other.reason ? `. ${other.reason}` : ""}${inside ? ". Already in this version" : ""}`,
      );
    }
    return { tried: OPERATORS.filter((operator) => tried.has(operator)), attempts: attempts.slice(-20) };
  },
});

export const describe = internalMutation({
  args: {
    versionId: v.id("versions"),
    operator: vOperator,
    title: v.string(),
    explanation: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { versionId, ...rest }) => {
    await ctx.db.patch("versions", versionId, rest);
    return null;
  },
});

const percent = (energy: number): string => {
  const gain = Math.round(gainOf(energy) * 100);
  return gain >= 0 ? `${gain}% faster than the original` : `${-gain}% slower than the original`;
};

/** The end of one version: it lives, wanders, is rejected or dies. */
export const settle = internalMutation({
  args: {
    versionId: v.id("versions"),
    result: v.union(
      v.object({ status: v.union(v.literal("died"), v.literal("empty")), reason: v.string() }),
      v.object({
        status: v.literal("judged"),
        speed: vSpeed,
        energy: v.number(),
        patchId: v.id("_storage"),
        diffId: v.id("_storage"),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { versionId, result }) => {
    const version = await ctx.db.get("versions", versionId);
    if (!version || version.status !== "testing") return null;
    const { runId } = version;
    const finishedAt = Date.now();
    const who = `Machine ${version.machine + 1}: ${version.title}`;
    if (result.status !== "judged") {
      const { status, reason } = result;
      const title = status === "empty" ? "Nothing left to change" : version.title;
      await ctx.db.patch("versions", version._id, { status, reason, title, finishedAt });
      await say(
        ctx,
        runId,
        status === "died" ? `${who}. Died: ${reason}` : `Machine ${version.machine + 1}: ${reason}`,
        status === "died" ? "warn" : "info",
      );
      return null;
    }
    const { speed, energy, patchId, diffId } = result;
    const run = await get(ctx, runId);
    const parent = await ctx.db.get("versions", version.parentId!);
    const machine = await ctx.db
      .query("machines")
      .withIndex("by_run", (q) => q.eq("runId", runId).eq("machine", version.machine))
      .unique();
    const noise = machine?.measured?.noise ?? 0;
    const status = decide(energy - (parent?.energy ?? 0), version.temperature, noise, Math.random());
    const reason = {
      better: "Faster than the version it came from",
      wandered: "Not faster, but kept while it is hot. A better version may come from it",
      rejected: "Works the same, but is not clearly faster than the version it came from",
    }[status];
    await ctx.db.patch("versions", version._id, { status, reason, speed, energy, patchId, diffId, finishedAt });
    if (KEPT.has(status) && machine?.measured)
      await ctx.db.patch("machines", machine._id, { measured: { ...machine.measured, currentId: version._id } });
    if (status === "better" && energy < run.bestEnergy)
      await ctx.db.patch("runs", runId, { bestId: version._id, bestEnergy: energy });
    await say(
      ctx,
      runId,
      `${who}. ${{ better: "Kept", wandered: "Kept for now", rejected: "No better than before, so dropped" }[status]}: ${percent(energy)}`,
    );
    return null;
  },
});

export const tokenBudget = internalQuery({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }): Promise<number> => {
    const run = await get(ctx, runId);
    return Math.max(0, Math.min(EVOLVE.tokensPerRun - run.llmTokensUsed, await patchTokensLeft(ctx)));
  },
});
export const addTokens = internalMutation({
  args: { runId: v.id("runs"), tokens: v.number() },
  returns: v.null(),
  handler: async (ctx, { runId, tokens }) => {
    const run = await get(ctx, runId);
    await ctx.db.patch("runs", runId, { llmTokensUsed: run.llmTokensUsed + tokens });
    await spendPatchTokens(ctx, tokens);
    return null;
  },
});

/** Returns whether any version was better, so there is something to prove. */
export const startProof = internalMutation({
  args: { runId: v.id("runs") },
  returns: v.boolean(),
  handler: async (ctx, { runId }) => {
    const run = await get(ctx, runId);
    if (!run.bestId) return false;
    await ctx.db.patch("runs", runId, { status: "proving", temperature: 0 });
    await say(ctx, runId, "Racing the winner against the original on a new machine");
    return true;
  },
});

export const saveArena = internalMutation({
  args: { runId: v.id("runs"), arena: v.object({ sandboxId: v.string(), place: vPlace }) },
  returns: v.null(),
  handler: async (ctx, { runId, arena }) => {
    await ctx.db.patch("runs", runId, { arena, turns: [] });
    return null;
  },
});
export const saveTurn = internalMutation({
  args: { runId: v.id("runs"), turnId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { runId, turnId }) => {
    const run = await get(ctx, runId);
    await ctx.db.patch("runs", runId, { turns: [...(run.turns ?? []), turnId] });
    await say(ctx, runId, `Race ${(run.turns?.length ?? 0) + 1} of 4 is done`);
    return null;
  },
});
export const saveProof = internalMutation({
  args: { runId: v.id("runs"), proof: vProof, filmBeforeId: v.id("_storage"), filmAfterId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { runId, ...rest }) => {
    await ctx.db.patch("runs", runId, rest);
    return null;
  },
});

export const finish = internalMutation({
  args: { runId: v.id("runs") },
  returns: v.null(),
  handler: async (ctx, { runId }) => {
    const { bestId, proof } = await get(ctx, runId);
    const [message, level] = !bestId
      ? (["No version was clearly faster than the original. Nothing to hand over", "warn"] as const)
      : !proof
        ? (["The winner is ready, but the final race did not finish, so its gain is not proved", "warn"] as const)
        : proof.problem
          ? ([`The winner failed the last check: ${proof.problem}`, "warn"] as const)
          : ([`Done. The winner is ${percent(proof.energy)}`, "info"] as const);
    await say(ctx, runId, message, level);
    await ctx.db.patch("runs", runId, { status: "done", temperature: 0, finishedAt: Date.now() });
    return null;
  },
});

async function publicRun(ctx: QueryCtx, run: Doc<"runs">): Promise<Infer<typeof vPublicRun>> {
  const url = async (id: Id<"_storage"> | undefined) => (id ? await ctx.storage.getUrl(id) : null);
  const best = run.bestId ? await ctx.db.get("versions", run.bestId) : null;
  return {
    _id: run._id,
    name: run.name,
    repoUrl: run.repo?.url ?? null,
    status: run.status,
    shareSlug: run.shareSlug,
    error: run.error ?? null,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? null,
    commit: run.repo ? (run.commit ?? null) : null,
    generation: run.generation,
    generations: run.generations,
    temperature: run.temperature,
    rewrites: run.rewrites,
    base: run.base ?? null,
    guards: run.guards ?? null,
    tests: run.tests ?? null,
    bestId: run.bestId ?? null,
    bestEnergy: run.bestEnergy,
    bestSpeed: best?.speed ?? null,
    proof: run.proof ?? null,
    patchUrl: await url(best?.patchId),
    filmBeforeUrl: await url(run.filmBeforeId),
    filmAfterUrl: await url(run.filmAfterId),
  };
}

/** Anyone with the link can watch. */
export const getRun = query({
  args: { shareSlug: v.string() },
  returns: v.union(v.object({ run: vPublicRun, versions: v.array(vPublicVersion), waiting: v.number() }), v.null()),
  handler: async (ctx, { shareSlug }) => {
    const run = await ctx.db
      .query("runs")
      .withIndex("by_slug", (q) => q.eq("shareSlug", shareSlug))
      .unique();
    if (!run) return null;
    const waiting =
      run.status === "queued"
        ? (
            await ctx.db
              .query("runs")
              .withIndex("by_status", (q) => q.eq("status", "queued").lt("startedAt", run.startedAt))
              .take(50)
          ).length + 1
        : 0;
    const versions = await Promise.all(
      (await versionsOf(ctx, run._id)).map(async (version) => ({
        _id: version._id,
        machine: version.machine,
        generation: version.generation,
        temperature: version.temperature,
        parentId: version.parentId ?? null,
        partnerId: version.operator === "cross" ? (version.partnerId ?? null) : null,
        operator: version.operator ?? null,
        title: version.title,
        explanation: version.explanation ?? null,
        status: version.status,
        speed: version.speed ?? null,
        energy: version.energy ?? null,
        reason: version.reason ?? null,
        diffUrl: version.diffId ? await ctx.storage.getUrl(version.diffId) : null,
        startedAt: version.startedAt,
        finishedAt: version.finishedAt ?? null,
      })),
    );
    return { run: await publicRun(ctx, run), versions, waiting };
  },
});

export const listRunSteps = query({
  args: { runId: v.id("runs") },
  returns: v.array(vPublicRunStep),
  handler: async (ctx, { runId }) =>
    (
      await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .order("desc")
        .take(200)
    ).map(({ _id, message, level, at }) => ({ _id, message, level, at })),
});

export const listRuns = query({
  args: { clientId: v.string() },
  returns: v.array(vPublicRun),
  handler: async (ctx, { clientId }) => {
    checkClientId(clientId);
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .order("desc")
      .take(12);
    return await Promise.all(runs.map((run) => publicRun(ctx, run)));
  },
});

/** The newest proved run of the example shop. It holds nobody's code, so everybody may see it. */
export const exampleRun = query({
  args: {},
  returns: v.union(vPublicRun, v.null()),
  handler: async (ctx) => {
    const done = await ctx.db
      .query("runs")
      .withIndex("by_status", (q) => q.eq("status", "done"))
      .order("desc")
      .take(50);
    const run = done.find((other) => !other.repo && other.proof && !other.proof.problem);
    return run ? await publicRun(ctx, run) : null;
  },
});
