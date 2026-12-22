import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProbeConfig } from "../../probe/config";
// @ts-expect-error a plain script without types
import { render } from "../../scripts/embed-probe.mjs";
import type { ControlResult } from "../../shared/press";
import type { PageResult, RawError } from "../../shared/types";
import { makeWork, runProbe, verdict } from "./run";
import { startBrokenSite, type Site } from "./site";

const work = makeWork();
let site: Site;
const probe = (over: Partial<ProbeConfig>, name: string) => runProbe(site, work, name, over);
const pages = new Map<string, PageResult>();
const links: RawError[] = [];
const controls = new Map<string, ControlResult>();
const pressed: RawError[] = [];
const listed: ControlResult[] = [];

beforeAll(async () => {
  site = await startBrokenSite();
  const paths = ["/", "/crash", "/api-page", "/image", "/logs", "/writes", "/clean", "/gone", "/private"];
  const at = (names: string[]) => names.map((p) => site.origin + p);
  const [plain, react, buttons, unverified] = await Promise.all([
    probe({ urls: at(paths) }, "a"),
    probe({ urls: at(["/react"]), press: true }, "c"),
    probe({ urls: at(["/controls"]), press: true }, "d"),
    probe({ urls: at(["/controls"]) }, "e"),
  ]);
  for (const line of [...react, ...buttons]) {
    if (line.type !== "control") continue;
    const result = line.result as ControlResult;
    controls.set(result.label, result);
    pressed.push(...(line.errors as RawError[]));
  }
  for (const line of unverified) if (line.type === "control") listed.push(line.result as ControlResult);
  for (const line of plain) {
    if (line.type === "page") pages.set((line.result as PageResult).path, line.result as PageResult);
    if (line.type === "link") links.push(line.error as RawError);
  }
}, 90_000);
afterAll(() => site.close());

describe("probe", () => {
  it("ships the current probe source", async () => {
    expect(readFileSync("shared/generated/sandboxFiles.ts", "utf8")).toBe(await render());
  });
  it("records each kind of problem", () => {
    const kind = (path: string) => pages.get(path)?.errors.map((e) => e.kind);
    expect(kind("/crash")).toEqual(["uncaught"]);
    expect(pages.get("/crash")!.errors[0]!.stack).toContain("/crash");
    expect(kind("/api-page")).toEqual(["http_error"]);
    expect(kind("/image")).toEqual(["broken_asset"]);
    expect(kind("/logs")).toEqual(["console"]);
    expect(kind("/gone")).toEqual(["document_error"]);
    expect(pages.get("/clean")!.outcome).toBe("ok");
  });
  it("takes a screenshot of pages with a problem only", () => {
    expect(existsSync(join(work, "a", pages.get("/crash")!.screenshot!))).toBe(true);
    expect(pages.get("/clean")!.screenshot).toBeUndefined();
  });
  it("finds dead links, and skips robots rules and logout links", () => {
    expect(links.map((l) => l.path)).toEqual(["/dead"]);
    expect(site.seen.some((r) => /logout|secret/.test(r.url))).toBe(false);
  });
  it("sends no write in Watch mode and does not blame the page for it", () => {
    expect(site.seen.every((r) => r.method === "GET")).toBe(true);
    expect(pages.get("/writes")).toMatchObject({ outcome: "ok", blockedWrites: 1 });
  });
  it("reports a control that does nothing, and only that", () => {
    const dead = [...controls.values()].filter((c) => c.outcome === "dead").map((c) => c.label);
    expect(dead.sort()).toEqual(["Careers", "Get started", "Upgrade"]);
  });
  it("says what the other controls did", () => {
    const outcome = (label: string) => controls.get(label)?.outcome;
    for (const label of ["Menu", "Ask", "Count", "Inside a card", "Copy"]) expect(outcome(label), label).toBe("works");
    for (const label of ["Totals", "Load more", "Profile"]) expect(outcome(label), label).toBe("breaks");
    for (const label of ["Log", "Empty handler"]) expect(outcome(label), label).toBe("quiet");
    for (const label of ["Off", "Delete everything", "Search", "Add"]) expect(outcome(label), label).toBe("skipped");
    expect(outcome("Save")).toBe("held");
    expect(pressed).toHaveLength(6);
  });
  it("only lists the controls of a site nobody has verified", () => {
    expect(listed.length).toBe(13);
    expect(listed.every((c) => c.outcome === "listed" || c.outcome === "skipped")).toBe(true);
  });
  it("saves, deletes and signs out of nothing while pressing", () => {
    expect(site.seen.some((r) => /save|wipe|logout/.test(r.url))).toBe(false);
  });
  it("does not follow a redirect to a private address", () => {
    expect(pages.get("/private")!.finalUrl).not.toContain("169.254.169.254/latest");
    expect(pages.get("/private")!.outcome).toBe("skipped");
  });
  it("refuses a private host that is not allowed", async () => {
    const before = site.seen.length;
    await probe({ urls: [`${site.origin}/`], allowHosts: [] }, "b");
    expect(site.seen.length).toBe(before);
  });
});

describe("reproduction tests", () => {
  it("fail while the bug exists and pass once it is fixed", async () => {
    const errors = [...[...pages.values()].flatMap((p) => p.errors), ...links, ...pressed];
    expect(errors.length).toBe(12);
    const broken = await verdict(site, work, errors);
    expect(broken.text).toMatch(/12 failed/);
    // Each one failed on its own assertion, not because the test could not run.
    expect(broken.assertions).toBe(12);
    site.fix();
    expect((await verdict(site, work, errors)).text).toMatch(/12 passed/);
  }, 90_000);
});
