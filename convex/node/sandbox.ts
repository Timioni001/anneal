"use node";
import { Daytona, DaytonaForbiddenError, DaytonaNotFoundError, Image, type Sandbox } from "@daytonaio/sdk";
import { SANDBOX_FILES } from "../../shared/generated/sandboxFiles";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { AuditError, requireEnv } from "./errors";

/** Keep in step with the exact version in package.json, so the browser and the client match. */
const PLAYWRIGHT = "1.63.0";
const SHARP = "0.35.6";
const SNAPSHOT = `anneal-playwright-${PLAYWRIGHT.replaceAll(".", "-")}-v2`;
/** What DAYTONA_API_KEY must be allowed to do. */
export const DAYTONA_PERMISSIONS = ["write:snapshots", "delete:snapshots", "write:sandboxes", "delete:sandboxes"];
export const HOME = "/opt/anneal";
/** Everything a run writes. The repo, results and logs all live here. */
export const RUN = `${HOME}/run`;

export const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

export function daytonaClient(): Daytona {
  return new Daytona({
    apiKey: requireEnv("DAYTONA_API_KEY"),
    ...(process.env.DAYTONA_API_URL ? { apiUrl: process.env.DAYTONA_API_URL } : {}),
  });
}

/** Builds the browser image once per Daytona account. Every later audit starts from the cached snapshot. */
async function ensureSnapshot(daytona: Daytona, onBuild: () => Promise<unknown>): Promise<void> {
  const existing = await daytona.snapshot.get(SNAPSHOT).catch((error: unknown) => {
    if (error instanceof DaytonaNotFoundError) return null;
    throw error;
  });
  if (existing?.state === "active") return;
  if (existing?.state === "inactive") {
    await daytona.snapshot.activate(existing);
    return;
  }
  if (existing && (existing.state === "error" || existing.state === "build_failed")) {
    await daytona.snapshot.delete(existing);
  } else if (existing) {
    // Another audit is building it right now.
    const deadline = Date.now() + 8 * 60_000;
    while (Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 5000));
      if ((await daytona.snapshot.get(SNAPSHOT)).state === "active") return;
    }
    throw new AuditError("The browser image is still being built. Try again in a few minutes.");
  }
  await onBuild();
  const image = Image.base(`mcr.microsoft.com/playwright:v${PLAYWRIGHT}-noble`)
    .runCommands(
      "apt-get update && apt-get install -y --no-install-recommends git ripgrep && rm -rf /var/lib/apt/lists/*",
      `mkdir -p ${HOME} && cd ${HOME} && npm init -y && npm install --no-audit --no-fund playwright@${PLAYWRIGHT} @playwright/test@${PLAYWRIGHT} sharp@${SHARP}`,
    )
    .workdir(HOME);
  await daytona.snapshot.create(
    { name: SNAPSHOT, image, resources: { cpu: 2, memory: 3, disk: 8 } },
    { timeout: 12 * 60 },
  );
}

/** Makes sure the image every sandbox starts from is there. */
export async function ensureImage(log: (message: string) => Promise<unknown>): Promise<void> {
  await ensureSnapshot(daytonaClient(), () =>
    log("Building the browser image. This happens once and takes a few minutes."),
  ).catch((error: unknown) => {
    if (error instanceof DaytonaForbiddenError)
      throw new AuditError(`Daytona refused DAYTONA_API_KEY. It needs ${DAYTONA_PERMISSIONS.join(", ")}.`);
    throw error;
  });
}

/** Starts a sandbox, records it for cleanup, and uploads the probe files. */
export async function openSandbox(
  ctx: ActionCtx,
  owner: { auditId: Id<"audits"> } | { runId: Id<"runs"> },
  kind: "probe" | "heal" | "evolve" | "prove",
  log: (message: string) => Promise<unknown>,
): Promise<Sandbox> {
  const daytona = daytonaClient();
  await ensureImage(log);
  const sandbox = await daytona.create(
    {
      snapshot: SNAPSHOT,
      labels: { app: "anneal", ...("runId" in owner ? { run: owner.runId } : { audit: owner.auditId }), kind },
      // Backstops in case nothing on our side survives to delete it.
      ephemeral: true,
      autoStopInterval: 15,
      ttlMinutes: 45,
    },
    { timeout: 180 },
  );
  try {
    await ctx.runMutation(internal.pipeline.addSandbox, { ...owner, sandboxId: sandbox.id });
    await exec(sandbox, `mkdir -p ${RUN}`);
    await sandbox.fs.uploadFiles(
      Object.entries(SANDBOX_FILES).map(([name, text]) => ({
        source: Buffer.from(text),
        destination: `${HOME}/${name}`,
      })),
    );
    return sandbox;
  } catch (error) {
    await closeSandbox(ctx, sandbox.id);
    throw error;
  }
}

export async function closeSandbox(ctx: ActionCtx, sandboxId: string): Promise<void> {
  const daytona = daytonaClient();
  try {
    await (await daytona.get(sandboxId)).delete(60);
  } catch (error) {
    // Already gone is what we want. Anything else stays on the list for the sweep.
    if (!(error instanceof DaytonaNotFoundError)) {
      console.error("could not delete sandbox", sandboxId, error);
      return;
    }
  }
  await ctx.runMutation(internal.pipeline.markSandboxDeleted, { sandboxId });
}

export interface CommandResult {
  exitCode: number;
  output: string;
}

/** A quick command. The shell is explicit because Daytona does not promise one. */
export async function exec(sandbox: Sandbox, command: string, seconds = 60): Promise<CommandResult> {
  const result = await sandbox.process.executeCommand(`bash -c ${shellQuote(command)}`, undefined, undefined, seconds);
  return { exitCode: result.exitCode, output: result.result };
}

/**
 * A command that may take minutes, such as an install. It runs in a background
 * session and is polled, so no single HTTP request has to stay open that long.
 */
export async function execLong(
  sandbox: Sandbox,
  name: string,
  command: string,
  options: { cwd: string; seconds: number; env?: Record<string, string> },
): Promise<CommandResult> {
  const id = `${name}-${Date.now()}`;
  const log = `${RUN}/${id}.log`;
  const code = `${RUN}/${id}.code`;
  const env = Object.entries(options.env ?? {})
    .map(([key, value]) => `${key}=${shellQuote(value)}`)
    .join(" ");
  const seconds = Math.max(5, Math.round(options.seconds));
  const script = `cd ${shellQuote(options.cwd)} && env ${env} timeout -k 5 ${seconds} bash -c ${shellQuote(command)}`;
  await sandbox.process.createSession(id);
  try {
    await sandbox.process.executeSessionCommand(id, {
      command: `bash -c ${shellQuote(`(${script}) > ${log} 2>&1; echo $? > ${code}`)}`,
      runAsync: true,
    });
    const deadline = Date.now() + (seconds + 20) * 1000;
    let wait = 500;
    while (Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, wait));
      wait = Math.min(wait * 1.5, 3000);
      const done = await exec(sandbox, `cat ${code} 2>/dev/null`);
      if (done.output.trim()) {
        const output = (await exec(sandbox, `tail -c 12000 ${log}`)).output;
        return { exitCode: Number(done.output.trim()), output };
      }
    }
    return { exitCode: 124, output: `${(await exec(sandbox, `tail -c 12000 ${log}`)).output}\nTimed out.` };
  } finally {
    await sandbox.process.deleteSession(id).catch(() => {});
  }
}
