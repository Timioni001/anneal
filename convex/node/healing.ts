"use node";
import { DaytonaGitAuthFailedError, DaytonaGitRepoNotFoundError, type Sandbox } from "@daytonaio/sdk";
import { v } from "convex/values";
import { filesFromStack, matchRepoFile, searchTerms, securityTerms } from "../../shared/context";
import { validateDiff } from "../../shared/diff";
import { normalizeMessage } from "../../shared/normalize";
import { regressionTestProblem, stripFence } from "../../shared/regressionTest";
import { planRepo } from "../../shared/repoPlan";
import { pathOf } from "../../shared/site";
import { LIMITS, type HealStatus, type StepLevel } from "../../shared/types";
import { readVerdict, type Verdict } from "../../shared/verdict";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import { AuditError, captureBackendError } from "./errors";
import { FixConversation, type Fix } from "./llm";
import { groupAndSave } from "./grouping";
import { pressEvents } from "./pressing";
import { runProbe } from "./probeRunner";
import { daytonaClient, exec, execLong, HOME, openSandbox, RUN, shellQuote } from "./sandbox";

const REPO = `${RUN}/repo`;
const APP_LOG = `${RUN}/app.log`;
const APP_PID = `${RUN}/app.pid`;
/** Keeps tools quiet, non-interactive and away from the user's own browser. */
const APP_ENV = "BROWSER=none NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 FORCE_COLOR=0 PORT=3000";

type Heal = NonNullable<Doc<"audits">["heal"]>;

const tail = (text: string, max = 3000): string => {
  const clean = text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").trim();
  return clean.length > max ? `…${clean.slice(-max)}` : clean;
};
const lastLine = (text: string): string => tail(text, 2000).split("\n").filter(Boolean).pop()?.slice(0, 200) ?? "";

async function stopApp(sandbox: Sandbox): Promise<void> {
  // setsid gave the app its own process group, so this also stops what it spawned.
  await exec(
    sandbox,
    `if [ -s ${APP_PID} ]; then P=$(cat ${APP_PID}); kill -TERM -- -$P 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 -- -$P 2>/dev/null || break; sleep 0.2; done; kill -KILL -- -$P 2>/dev/null; rm -f ${APP_PID}; fi; true`,
  );
}

/** Starts the app from a clean process group and returns its local URL, or null if it never answers. */
async function startApp(sandbox: Sandbox, start: string, timeoutMs: number): Promise<string | null> {
  await stopApp(sandbox);
  await exec(
    sandbox,
    `cd ${REPO}; : > ${APP_LOG}; env ${APP_ENV} setsid nohup bash -c ${shellQuote(start)} > ${APP_LOG} 2>&1 < /dev/null & echo $! > ${APP_PID}`,
  );
  const seconds = Math.max(5, Math.round(timeoutMs / 1000));
  const result = await execLong(sandbox, "wait", `node ${HOME}/waitForApp.mjs ${APP_LOG} ${seconds * 1000}`, {
    cwd: HOME,
    seconds: seconds + 5,
  });
  return /http:\/\/localhost:\d+/.exec(result.output)?.[0] ?? null;
}

async function runTest(
  sandbox: Sandbox,
  name: string,
  code: string,
  baseUrl: string,
): Promise<{ verdict: Verdict; output: string }> {
  // The folder sits next to node_modules, so the import of @playwright/test resolves.
  const dir = `${HOME}/run/tests-${name}`;
  await exec(sandbox, `rm -rf ${dir} && mkdir -p ${dir}`);
  await sandbox.fs.uploadFile(Buffer.from(code), `${dir}/${name}.spec.js`);
  const result = await execLong(sandbox, name, `npx playwright test --config playwright.config.mjs`, {
    cwd: HOME,
    seconds: 100,
    env: { BASE_URL: baseUrl, ANNEAL_TESTS: dir, CI: "1", FORCE_COLOR: "0" },
  });
  return { verdict: readVerdict(result.exitCode, result.output), output: tail(result.output) };
}

/** Clones and starts the repo. Returns whether there is a running copy to work on. */
export const prepare = internalAction({
  args: { auditId: v.id("audits") },
  returns: v.boolean(),
  handler: async (ctx, { auditId }): Promise<boolean> => {
    const { audit, site } = await ctx.runQuery(internal.pipeline.load, { auditId });
    const all = await ctx.runQuery(internal.pipeline.loadFindings, { auditId });
    const log = (message: string, level: StepLevel = "info") =>
      ctx.runMutation(internal.pipeline.log, { auditId, message, level });

    const own = all.filter((finding) => !finding.thirdParty);
    const chosen = own.slice(0, LIMITS.maxHealFindings);
    // The live buttons were pressed if the owner allowed it. If not, the copy's buttons still can be.
    const needed = own.length > 0 || !site.ownerVerified;
    await ctx.runMutation(internal.pipeline.setStatus, {
      auditId,
      status: "healing",
      message: needed ? "Making a copy of the repo in a new sandbox" : "Nothing in your code needs a fix",
    });
    if (!needed) return false;

    try {
      if (!audit.repoUrl) throw new AuditError("This site has no repo. Add a public GitHub repo to use Heal.");
      const sandbox = await openSandbox(ctx, auditId, "heal");
      const deadline = Date.now() + LIMITS.healPhaseMs;

      if (site.ownerVerified && chosen.length > 0) {
        // Beyond the Watch probes, the live site is only opened again when its owner has proved control.
        let live = 0;
        for (const finding of chosen) {
          if ((await runTest(sandbox, "live", finding.reproTest, audit.origin)).verdict === "fail") live++;
        }
        await log(`Ran the repro tests on the live site again: ${live} of ${chosen.length} still fail there`);
      }

      await log(`Cloning ${audit.repoUrl}`);
      try {
        await sandbox.git.clone(audit.repoUrl, REPO, undefined, undefined, undefined, undefined, undefined, 1);
      } catch (error) {
        if (error instanceof DaytonaGitAuthFailedError || error instanceof DaytonaGitRepoNotFoundError) {
          throw new AuditError("The repo could not be cloned. Check that the address is right and the repo is public.");
        }
        throw error;
      }
      // Commits are local and never pushed. The remote is removed so nothing can push by accident.
      await exec(
        sandbox,
        `cd ${REPO} && git remote remove origin; git config user.email anneal@localhost; git config user.name anneal`,
      );

      const listing = await exec(
        sandbox,
        `cd ${REPO} && git ls-files | grep -E '^([^/]+|[^/]+/index\\.html)$' | head -n 500`,
      );
      const files = listing.output.split("\n").filter(Boolean);
      const manifest = files.includes("package.json") ? (await exec(sandbox, `cat ${REPO}/package.json`)).output : null;
      const planned = planRepo(files, manifest, `${HOME}/staticServer.mjs`);
      if (!planned.ok) throw new AuditError(`${planned.reason} Anneal cannot start this app.`);
      const { install, start, test } = planned.plan;

      if (install) {
        await log(`Installing dependencies with ${planned.plan.manager}`);
        const result = await execLong(sandbox, "install", install, { cwd: REPO, seconds: 6 * 60, env: { CI: "1" } });
        if (result.exitCode !== 0)
          throw new AuditError(`The repo's dependencies did not install. ${lastLine(result.output)}`);
      }
      let baseline: Heal["baseline"] = "none";
      if (test) {
        await log("Running the repo's own tests before any change");
        const result = await execLong(sandbox, "baseline", test, { cwd: REPO, seconds: 4 * 60, env: { CI: "1" } });
        baseline = result.exitCode === 0 ? "pass" : "fail";
        await log(
          baseline === "pass"
            ? "The repo's tests pass"
            : "The repo's tests already fail without any change, so no patch can be marked as verified",
          baseline === "pass" ? "info" : "warn",
        );
      } else await log("The repo has no test script, so patches are checked with the browser tests only", "warn");

      await log("Starting the app in the sandbox");
      const baseUrl = await startApp(sandbox, start, Math.min(4 * 60_000, deadline - Date.now()));
      if (!baseUrl) {
        const output = (await exec(sandbox, `tail -c 3000 ${APP_LOG}`)).output;
        throw new AuditError(`The app did not start with "${start}". ${lastLine(output)}`);
      }
      await log(`The app is running at ${baseUrl} inside the sandbox`);
      await ctx.runMutation(internal.pipeline.saveHealTarget, {
        auditId,
        heal: { sandboxId: sandbox.id, baseUrl, start, test, baseline, deadline },
      });
      return true;
    } catch (error) {
      // The Watch results are still good, so the audit goes on and says why Heal stopped.
      const known = error instanceof AuditError;
      if (!known) await captureBackendError(error, "healing", auditId);
      const reason = known ? error.message : "The repair sandbox stopped working. Start the audit again.";
      await log(reason, "error");
      for (const { _id: findingId } of chosen)
        await ctx.runMutation(internal.pipeline.saveHeal, { findingId, healStatus: "failed", healNote: reason });
      return false;
    }
  },
});

/**
 * Presses every button in the sandbox copy when the live site is not verified.
 * Only pages that open there without a problem count: a copy without its settings breaks in ways the site does not.
 */
export const pressCopy = internalAction({
  args: { auditId: v.id("audits") },
  returns: v.null(),
  handler: async (ctx, { auditId }) => {
    const { audit, site } = await ctx.runQuery(internal.pipeline.load, { auditId });
    if (site.ownerVerified || !audit.heal) return null;
    const { baseUrl, sandboxId } = audit.heal;
    const log = (message: string, level: StepLevel = "info") =>
      ctx.runMutation(internal.pipeline.log, { auditId, message, level });
    try {
      const routes = await ctx.runQuery(internal.pipeline.loadRoutes, { auditId });
      const local = new Map(
        routes
          .filter((route) => route.probeStatus === "ok" || route.probeStatus === "problem")
          .slice(0, LIMITS.maxCopyPages)
          .map((route) => [new URL(pathOf(route.url), baseUrl).href, route.url]),
      );
      if (local.size === 0) return null;
      await log("Pressing every button in the copy of the repo");
      const sandbox = await daytonaClient().get(sandboxId);
      const toLive = (url: string) => local.get(url) ?? url;
      const healthy = new Set<string>();
      const events = pressEvents(ctx, auditId, sandbox, toLive);
      let cleared = false;
      const output = await runProbe(
        sandbox,
        "copy",
        {
          origin: new URL(baseUrl).origin,
          urls: [...local.keys()],
          readOnly: true,
          press: true,
          secure: false,
          allowHosts: [new URL(baseUrl).host],
          robots: { rules: [] },
          maxMs: LIMITS.pressCopyMs,
          maxLinkChecks: 0,
        },
        {
          onPage: async (page) => void (page.outcome === "ok" && healthy.add(page.url)),
          onControls: async (all) => {
            const controls = all.filter((control) => healthy.has(control.pageUrl));
            if (controls.length === 0) return;
            if (!cleared) await ctx.runMutation(internal.pipeline.clearControls, { auditId });
            cleared = true;
            await events.onControls(controls);
          },
          onBroken: async (errors, screenshot, outDir) =>
            healthy.has(errors[0]!.pageUrl) ? events.onBroken(errors, screenshot, outDir) : [],
          onPressed: async (url, complete) => void (healthy.has(url) && (await events.onPressed(url, complete))),
        },
      );
      const errors = output.pressed
        // A failed request says more about the copy's missing settings than about the code.
        .filter((error) => error.kind === "dead_control" || error.kind === "uncaught")
        .map((error) => ({
          ...error,
          pageUrl: toLive(error.pageUrl),
          path: pathOf(toLive(error.pageUrl)),
          onCopy: true,
        }));
      if (errors.length > 0) await groupAndSave(ctx, audit, errors, []);
    } catch (error) {
      // The findings from the live site still get their repair attempt.
      await captureBackendError(error, "healing", auditId);
      await log("The buttons in the copy could not all be pressed", "warn");
    }
    return null;
  },
});

/** Source files for the prompt: the ones in the stack first, then the ones that mention the bug. */
async function gatherContext(sandbox: Sandbox, finding: Doc<"findings">, stack: string | undefined): Promise<string> {
  const listing = await exec(sandbox, `cd ${REPO} && git ls-files | head -n 4000`);
  const repoFiles = listing.output.split("\n").filter(Boolean);
  const isSource = (file: string) =>
    /\.([cm]?[jt]sx?|vue|svelte|astro|html?|css|php|py|rb|go|ejs|hbs|liquid|json)$/i.test(file) &&
    !/(^|\/)(package-lock|npm-shrinkwrap|tsconfig[^/]*)\.json$|\.min\./.test(file);
  const picked = new Set<string>();
  for (const path of filesFromStack(stack ?? "")) {
    const file = matchRepoFile(path, repoFiles);
    if (file) picked.add(file);
  }
  const terms =
    finding.category === "security"
      ? securityTerms(finding.message, finding.path)
      : searchTerms(finding.message, finding.path);
  if (terms.length > 0) {
    const patterns = terms.map((term) => `-e ${shellQuote(term)}`).join(" ");
    const hits = await exec(sandbox, `cd ${REPO} && git grep -cIF ${patterns} -- . | head -n 200`);
    const ranked = hits.output
      .split("\n")
      .map((line) => /^(.*):(\d+)$/.exec(line))
      .filter((match) => match !== null)
      .map((match) => ({ file: match[1]!, count: Number(match[2]) }))
      .filter(({ file }) => isSource(file) && !/(^|\/)(tests?|__tests__)\/|\.(test|spec)\./.test(file))
      .sort((a, b) => b.count - a.count);
    for (const { file } of ranked.slice(0, 8)) picked.add(file);
  }
  // The page's own file, for sites where the path is the file name.
  const page =
    pathOf(finding.pageUrl)
      .split("?")[0]!
      .replace(/^\/|\/$/g, "") || "index";
  for (const file of repoFiles) {
    if (picked.size >= 12) break;
    if (
      isSource(file) &&
      file
        .replace(/\.[^.]+$/, "")
        .replace(/\/(page|index)$/, "")
        .endsWith(page)
    )
      picked.add(file);
  }
  const sections: string[] = [`<file_list>\n${repoFiles.filter(isSource).slice(0, 300).join("\n")}\n</file_list>`];
  let budget = 60_000;
  for (const file of picked) {
    if (budget < 1000) break;
    const { exitCode, output } = await exec(
      sandbox,
      `head -c ${Math.min(24_000, budget)} ${shellQuote(`${REPO}/${file}`)}`,
    );
    if (exitCode !== 0) continue;
    sections.push(`<file path=${JSON.stringify(file)}>\n${output}\n</file>`);
    budget -= output.length;
  }
  return sections.join("\n\n");
}

/** Local builds are not minified, so the trace names real files and lines. */
async function localStack(sandbox: Sandbox, finding: Doc<"findings">, baseUrl: string): Promise<string | undefined> {
  if (finding.category !== "crash") return undefined;
  const url = new URL(pathOf(finding.pageUrl), baseUrl);
  const probe = await runProbe(sandbox, `local-${finding._id}`, {
    origin: url.origin,
    urls: [url.href],
    readOnly: false,
    press: false,
    secure: false,
    allowHosts: [url.host],
    robots: { rules: [] },
    maxMs: 45_000,
    maxLinkChecks: 0,
  }).catch(() => null);
  const same = probe?.pages
    .flatMap((page) => page.errors)
    .find(
      (error) => error.category === "crash" && normalizeMessage(error.message) === normalizeMessage(finding.message),
    );
  return same?.stack;
}

interface Attempt {
  status: "verified" | "patched" | "failed";
  /** What to tell the model, and in short form the reader. */
  problem: string;
  detail?: string;
  /** The patch as git wrote it. Set once it applied cleanly. */
  diff?: string;
}

async function tryFix(sandbox: Sandbox, heal: Heal, finding: Doc<"findings">, fix: Fix): Promise<Attempt> {
  const checked = validateDiff(fix.diff);
  if (!checked.ok) return { status: "failed", problem: checked.reason };
  const testProblem = regressionTestProblem(fix.regression_test);
  if (testProblem) return { status: "failed", problem: testProblem };

  const before = await runTest(sandbox, "regression", fix.regression_test, heal.baseUrl);
  if (before.verdict === "pass") {
    return { status: "failed", problem: "The regression test passes on the broken code, so it proves nothing." };
  }
  const patchFile = `${RUN}/fix.patch`;
  await sandbox.fs.uploadFile(Buffer.from(checked.diff), patchFile);
  const apply = (flags: string) => `git apply --index --recount --whitespace=nowarn ${flags} ${patchFile}`;
  const applied = await exec(
    sandbox,
    `cd ${REPO} && (${apply("")} || ${apply("-C1")} || ${apply("--ignore-whitespace -C1")}) 2>&1`,
  );
  if (applied.exitCode !== 0) {
    return { status: "failed", problem: "The patch does not apply to the repo.", detail: tail(applied.output, 1500) };
  }
  const diff = (await exec(sandbox, `cd ${REPO} && git diff --cached`)).output;
  const result = (status: Attempt["status"], problem: string, detail?: string): Attempt => ({
    status,
    problem,
    diff,
    ...(detail ? { detail } : {}),
  });

  const baseUrl = await startApp(sandbox, heal.start, 3 * 60_000);
  if (!baseUrl) {
    return result(
      "failed",
      "The app does not start with the patch.",
      tail((await exec(sandbox, `tail -c 3000 ${APP_LOG}`)).output),
    );
  }
  const repro = await runTest(sandbox, "repro", finding.reproTest, baseUrl);
  if (repro.verdict !== "pass") return result("failed", "The bug is still there with the patch.", repro.output);
  const regression = await runTest(sandbox, "regression", fix.regression_test, baseUrl);
  if (regression.verdict !== "pass")
    return result("failed", "The regression test fails with the patch.", regression.output);
  if (heal.test) {
    const own = await execLong(sandbox, "own-tests", heal.test, { cwd: REPO, seconds: 4 * 60, env: { CI: "1" } });
    if (heal.baseline === "fail") {
      return result(
        "patched",
        "The bug is gone, but the repo's own tests already failed before the patch, so it is not verified.",
      );
    }
    if (own.exitCode !== 0) return result("failed", "The patch breaks the repo's own tests.", tail(own.output));
    return result("verified", "The bug is gone and the repo's own tests pass.");
  }
  return result("verified", "The bug is gone. The repo has no tests of its own, so only the browser tests were run.");
}

async function heal(ctx: ActionCtx, auditId: Id<"audits">, findingId: Id<"findings">): Promise<void> {
  const { audit } = await ctx.runQuery(internal.pipeline.load, { auditId });
  const finding = await ctx.runQuery(internal.pipeline.loadFinding, { findingId });
  const target = audit.heal;
  if (!target) throw new Error("heal target is missing");
  // The log is public. Security findings are only for the owner, so work on them is not logged.
  const log = async (message: string, level: StepLevel = "info"): Promise<void> => {
    if (finding.category !== "security") await ctx.runMutation(internal.pipeline.log, { auditId, message, level });
  };
  const save = (healStatus: HealStatus, healNote: string, attempts = 0) =>
    ctx.runMutation(internal.pipeline.saveHeal, { findingId, healStatus, healNote, attempts });
  const outOfTime = () => Date.now() > target.deadline;
  const LATE = "The 20-minute limit for Heal was reached.";
  if (outOfTime()) {
    await save("failed", LATE);
    return void (await log(`Skipped “${finding.summary}”. ${LATE}`, "warn"));
  }

  const sandbox = await daytonaClient().get(target.sandboxId);
  const reset = () => exec(sandbox, `cd ${REPO} && git reset -q --hard`);
  await reset();
  const baseUrl = await startApp(sandbox, target.start, 3 * 60_000);
  if (!baseUrl) {
    await save("failed", "The app stopped and did not start again.");
    return void (await log(`The app did not start again, so “${finding.summary}” was skipped`, "error"));
  }
  const current: Heal = { ...target, baseUrl };

  let repro = await runTest(sandbox, "repro", finding.reproTest, baseUrl);
  if (repro.verdict === "error") repro = await runTest(sandbox, "repro", finding.reproTest, baseUrl);
  if (repro.verdict === "pass") {
    await save(
      "not_reproduced",
      "The repro test passes on the local copy. The live site may run an older version, or the bug depends on production data or settings.",
    );
    return void (await log(`Could not reproduce “${finding.summary}” locally`, "warn"));
  }
  if (repro.verdict === "error") {
    await save("failed", "The repro test could not run against the local copy.");
    return void (await log(`The repro test for “${finding.summary}” could not run`, "error"));
  }
  await save("reproduced", "The bug happens in the local copy too.");
  await log(`Reproduced “${finding.summary}” in the local copy`);

  const stack = (await localStack(sandbox, finding, baseUrl)) ?? finding.stackTrace;
  const context = await gatherContext(sandbox, finding, stack);
  const budget = await ctx.runQuery(internal.pipeline.patchBudget, { auditId });
  const conversation = new FixConversation(budget, (tokens) =>
    ctx.runMutation(internal.pipeline.addTokens, { auditId, tokens }),
  );
  let prompt = [
    `<bug>\n${finding.summary}\n\nMessage: ${finding.message}\nPage: ${pathOf(finding.pageUrl)}\n\nSteps:\n${finding.evidence.steps.map((step, i) => `${i + 1}. ${step}`).join("\n")}\n</bug>`,
    stack ? `<stack_trace>\n${stack}\n</stack_trace>` : "",
    `<repro_test>\n${finding.reproTest}\n</repro_test>`,
    `<repro_output>\n${repro.output}\n</repro_output>`,
    context,
    "Fix this bug.",
  ]
    .filter(Boolean)
    .join("\n\n");

  let last: { attempt: Attempt; fix: Fix } | null = null;
  let reason = "";
  let attempts = 0;
  while (attempts < LIMITS.maxPatchAttempts) {
    if (outOfTime()) {
      reason = LATE;
      break;
    }
    attempts++;
    await log(
      attempts === 1
        ? `Writing a patch for “${finding.summary}”`
        : `Writing patch ${attempts} of ${LIMITS.maxPatchAttempts}`,
    );
    const answer = await conversation.ask(prompt, Math.max(30_000, Math.min(6 * 60_000, target.deadline - Date.now())));
    if (!answer.ok) {
      reason = answer.reason;
      await log(answer.reason, "warn");
      if (!answer.retry) break;
      prompt = `${answer.reason} Send the complete fix again.`;
      continue;
    }
    const fix = { ...answer.fix, regression_test: stripFence(answer.fix.regression_test) };
    const attempt = await tryFix(sandbox, current, finding, fix);
    if (attempt.diff || !last) last = { attempt, fix };
    if (attempt.status !== "failed") {
      await store(ctx, findingId, attempt.status, attempt, fix, attempts);
      await log(
        attempt.status === "verified" ? `Verified the fix for “${finding.summary}”` : attempt.problem,
        attempt.status === "verified" ? "info" : "warn",
      );
      await reset();
      return;
    }
    reason = attempt.problem;
    await log(
      `${attempt.problem} ${attempts < LIMITS.maxPatchAttempts ? "Reverting and trying again" : "Reverting"}`,
      "warn",
    );
    await reset();
    // The regression test for the next attempt has to see the broken app again.
    if (attempt.diff) current.baseUrl = (await startApp(sandbox, target.start, 3 * 60_000)) ?? current.baseUrl;
    prompt = `${attempt.problem}${attempt.detail ? `\n\n<output>\n${attempt.detail}\n</output>` : ""}\n\nThe repo is back to its original state. Send a complete new diff against it, with its regression test.`;
  }
  const note = `No patch passed after ${attempts} ${attempts === 1 ? "attempt" : "attempts"}. ${reason}`;
  if (last?.attempt.diff) {
    await store(
      ctx,
      findingId,
      "failed",
      { ...last.attempt, problem: `${note} The last patch is kept below. It is not verified.` },
      last.fix,
      attempts,
    );
  } else await save("failed", note, attempts);
  await log(`Gave up on “${finding.summary}”. ${reason}`, "warn");
}

async function store(
  ctx: ActionCtx,
  findingId: Id<"findings">,
  healStatus: HealStatus,
  attempt: Attempt,
  fix: Fix,
  attempts: number,
): Promise<void> {
  const diff = attempt.diff!;
  await ctx.runMutation(internal.pipeline.saveHeal, {
    findingId,
    healStatus,
    healNote: attempt.problem,
    attempts,
    patch: {
      patchDiff: diff,
      patchStorageId: await ctx.storage.store(new Blob([diff], { type: "text/x-patch" })),
      patchExplanation: fix.explanation.slice(0, 4000),
      regressionTest: fix.regression_test,
    },
  });
}

export const healFinding = internalAction({
  args: { auditId: v.id("audits"), findingId: v.id("findings") },
  returns: v.null(),
  handler: async (ctx, { auditId, findingId }) => {
    try {
      await heal(ctx, auditId, findingId);
    } catch (error) {
      // One finding going wrong must not cost the others.
      const known = error instanceof AuditError;
      if (!known) await captureBackendError(error, "healing", auditId);
      const healNote = known
        ? error.message
        : "Something went wrong while working on this finding. Start the audit again.";
      await ctx.runMutation(internal.pipeline.saveHeal, { findingId, healStatus: "failed", healNote });
      await ctx.runMutation(internal.pipeline.log, { auditId, message: healNote, level: "error" });
    }
    return null;
  },
});
