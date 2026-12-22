"use node";
import type { Sandbox } from "@daytonaio/sdk";
import type { ControlResult } from "../../shared/press";
import type { RawError } from "../../shared/types";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import type { ProbeEvents } from "./probeRunner";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function describePresses(path: string, controls: readonly ControlResult[]): string | null {
  const of = (...outcomes: ControlResult["outcome"][]) => controls.filter((c) => outcomes.includes(c.outcome)).length;
  const pressed = of("works", "held", "quiet", "breaks", "dead");
  if (pressed === 0) return null;
  const bad = [
    of("dead") > 0 ? `${count(of("dead"), "does", "do")} nothing` : "",
    of("breaks") > 0 ? `${count(of("breaks"), "breaks", "break")}` : "",
  ].filter(Boolean);
  return `Pressed ${count(pressed, "button")} on ${path}. ${bad.length > 0 ? bad.join(", ") : "None are broken"}.`;
}

/** Saves what the browser learned from each press. Used for the live site and for Heal's copy of the repo. */
export function pressEvents(
  ctx: ActionCtx,
  auditId: Id<"audits">,
  sandbox: Sandbox,
  toLiveUrl: (url: string) => string = (url) => url,
): Required<Pick<ProbeEvents, "onControls" | "onBroken" | "onPressed">> {
  const byPage = new Map<string, ControlResult[]>();
  return {
    onControls: async (controls) => {
      for (const control of controls) {
        const page = toLiveUrl(control.pageUrl);
        byPage.set(page, [...(byPage.get(page) ?? []), control]);
      }
      await ctx.runMutation(internal.pipeline.saveControls, {
        auditId,
        controls: controls.map(({ pageUrl, label, outcome, note }) => ({
          pageUrl: toLiveUrl(pageUrl),
          label,
          outcome,
          ...(note ? { note } : {}),
        })),
      });
    },
    onBroken: async (errors: RawError[], screenshot, outDir) => {
      const image = screenshot ? await sandbox.fs.downloadFile(`${outDir}/${screenshot}`).catch(() => null) : null;
      const screenshotId = image
        ? await ctx.storage.store(new Blob([new Uint8Array(image)], { type: "image/jpeg" }))
        : undefined;
      return errors.map((error) => ({ ...error, ...(screenshotId ? { screenshotId } : {}) }));
    },
    onPressed: async (url, complete) => {
      const page = toLiveUrl(url);
      const controls = byPage.get(page) ?? [];
      await ctx.runMutation(internal.pipeline.setPressed, {
        auditId,
        url: page,
        complete,
        message: describePresses(new URL(page).pathname, controls),
        bad: controls.some((c) => c.outcome === "dead" || c.outcome === "breaks"),
      });
    },
  };
}
