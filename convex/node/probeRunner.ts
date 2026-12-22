"use node";
import type { Sandbox } from "@daytonaio/sdk";
import type { ProbeConfig } from "../../probe/config";
import type { ControlResult } from "../../shared/press";
import type { PageResult, RawError } from "../../shared/types";
import { LIMITS } from "../../shared/types";
import { AuditError } from "./errors";
import { exec, HOME, RUN } from "./sandbox";

type Line =
  | { type: "page"; result: PageResult }
  | { type: "link"; error: RawError }
  | { type: "control"; result: ControlResult; errors: RawError[]; screenshot?: string }
  | { type: "security"; error: RawError }
  | { type: "secured"; complete: boolean }
  | { type: "pressed"; url: string; complete: boolean }
  | { type: "done"; linksChecked: number; refusedHosts: string[] }
  | { type: "fatal"; message: string };

export interface ProbeOutput {
  pages: PageResult[];
  links: RawError[];
  /** What broke when a control was pressed. */
  pressed: RawError[];
  security: RawError[];
  /** Every security check got its answer. */
  secured: boolean;
  /** How many controls were found. */
  controls: number;
  linksChecked: number;
  timedOut: boolean;
}

/** What the caller does with results as they come in. */
export interface ProbeEvents {
  onPage?(page: PageResult, outDir: string): Promise<void>;
  /** Everything read in one go, so a page with 40 controls is one write and not 40. */
  onControls?(controls: ControlResult[]): Promise<void>;
  /** Fills in what only the caller can, such as the stored screenshot. */
  onBroken?(errors: RawError[], screenshot: string | undefined, outDir: string): Promise<RawError[]>;
  onPressed?(url: string, complete: boolean): Promise<void>;
}

type RunConfig = Omit<
  ProbeConfig,
  "outDir" | "slowPageMs" | "maxErrorsPerPage" | "intervalMs" | "maxControls" | "maxControlsPerPage" | "maxCorsChecks"
>;

/** Starts the probe in the background and hands over each page as soon as it is written. */
export async function runProbe(
  sandbox: Sandbox,
  name: string,
  config: RunConfig,
  events: ProbeEvents = {},
): Promise<ProbeOutput> {
  const outDir = `${RUN}/${name}`;
  const full: ProbeConfig = {
    ...config,
    outDir,
    intervalMs: LIMITS.minNavigationIntervalMs,
    slowPageMs: LIMITS.slowPageMs,
    maxCorsChecks: LIMITS.maxCorsChecks,
    maxControls: LIMITS.maxControls,
    maxControlsPerPage: LIMITS.maxControlsPerPage,
    maxErrorsPerPage: LIMITS.maxErrorsPerPage,
  };
  await exec(sandbox, `mkdir -p ${outDir}`);
  await sandbox.fs.uploadFile(Buffer.from(JSON.stringify(full)), `${outDir}/config.json`);
  await sandbox.process.createSession(name);
  const output: ProbeOutput = {
    pages: [],
    links: [],
    pressed: [],
    security: [],
    secured: false,
    controls: 0,
    linksChecked: 0,
    timedOut: false,
  };
  try {
    await sandbox.process.executeSessionCommand(name, {
      command: `cd ${HOME} && node probe.mjs ${outDir}/config.json > ${outDir}/log.txt 2>&1`,
      runAsync: true,
    });
    // The probe stops itself on time. The extra minute covers the page it is on.
    const deadline = Date.now() + config.maxMs + 60_000;
    let read = 0;
    while (Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 1500));
      const { output: text } = await exec(
        sandbox,
        `tail -n +${read + 1} ${outDir}/results.jsonl 2>/dev/null | head -c 4000000`,
      );
      let controls: ControlResult[] = [];
      const flush = async () => {
        if (controls.length > 0) await events.onControls?.(controls);
        controls = [];
      };
      for (const raw of text.split("\n")) {
        if (!raw.trim()) continue;
        let line: Line;
        try {
          line = JSON.parse(raw) as Line;
        } catch {
          break; // Half-written. The next read gets all of it.
        }
        read++;
        if (line.type === "page") {
          output.pages.push(line.result);
          await events.onPage?.(line.result, outDir);
        } else if (line.type === "link") output.links.push(line.error);
        else if (line.type === "security") output.security.push(line.error);
        else if (line.type === "secured") output.secured = line.complete;
        else if (line.type === "control") {
          output.controls++;
          controls.push(line.result);
          if (line.errors.length > 0)
            output.pressed.push(...((await events.onBroken?.(line.errors, line.screenshot, outDir)) ?? line.errors));
        } else if (line.type === "pressed") {
          await flush();
          await events.onPressed?.(line.url, line.complete);
        } else if (line.type === "done") {
          await flush();
          return { ...output, linksChecked: line.linksChecked };
        } else throw new Error(`probe: ${line.message}`);
      }
      await flush();
    }
    if (output.pages.length === 0)
      throw new AuditError("The browser opened no page in time. The site may be blocking automated visits.");
    return { ...output, timedOut: true };
  } finally {
    await sandbox.process.deleteSession(name).catch(() => {});
  }
}
