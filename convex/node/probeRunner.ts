"use node";
import type { Sandbox } from "@daytonaio/sdk";
import type { ProbeConfig } from "../../probe/config";
import type { PageResult, RawError } from "../../shared/types";
import { LIMITS } from "../../shared/types";
import { AuditError } from "./errors";
import { exec, HOME, RUN } from "./sandbox";

type Line =
  | { type: "page"; result: PageResult }
  | { type: "link"; error: RawError }
  | { type: "done"; linksChecked: number; refusedHosts: string[] }
  | { type: "fatal"; message: string };

export interface ProbeOutput {
  pages: PageResult[];
  links: RawError[];
  linksChecked: number;
  timedOut: boolean;
}

/** Starts the probe in the background and hands over each page as soon as it is written. */
export async function runProbe(
  sandbox: Sandbox,
  name: string,
  config: Omit<ProbeConfig, "outDir" | "slowPageMs" | "maxErrorsPerPage" | "intervalMs">,
  onPage: (page: PageResult, outDir: string) => Promise<void>,
): Promise<ProbeOutput> {
  const outDir = `${RUN}/${name}`;
  const full: ProbeConfig = {
    ...config,
    outDir,
    intervalMs: LIMITS.minNavigationIntervalMs,
    slowPageMs: LIMITS.slowPageMs,
    maxErrorsPerPage: LIMITS.maxErrorsPerPage,
  };
  await exec(sandbox, `mkdir -p ${outDir}`);
  await sandbox.fs.uploadFile(Buffer.from(JSON.stringify(full)), `${outDir}/config.json`);
  await sandbox.process.createSession(name);
  const output: ProbeOutput = { pages: [], links: [], linksChecked: 0, timedOut: false };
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
          await onPage(line.result, outDir);
        } else if (line.type === "link") output.links.push(line.error);
        else if (line.type === "done") return { ...output, linksChecked: line.linksChecked };
        else throw new Error(`probe: ${line.message}`);
      }
    }
    if (output.pages.length === 0)
      throw new AuditError("The browser opened no page in time. The site may be blocking automated visits.");
    return { ...output, timedOut: true };
  } finally {
    await sandbox.process.deleteSession(name).catch(() => {});
  }
}
