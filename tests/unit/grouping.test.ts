import { describe, expect, it } from "vitest";
import { groupErrors, matchesUserIssue, mergeByIssue, stepsFor, summarize } from "../../shared/grouping";
import { regressionTestProblem } from "../../shared/regressionTest";
import type { RawError } from "../../shared/types";

const error = (over: Partial<RawError> = {}): RawError => ({
  kind: "uncaught",
  category: "crash",
  pageUrl: "https://e.com/a",
  path: "/a",
  message: "TypeError: x is undefined",
  thirdParty: false,
  ...over,
});
const asset = (pageUrl: string): RawError =>
  error({
    kind: "broken_asset",
    category: "broken_asset",
    pageUrl,
    path: "/logo.png",
    message: "GET /logo.png 404",
    exchange: { method: "GET", url: "https://e.com/logo.png", status: 404 },
  });

describe("problems behind a button", () => {
  const control = { label: "Get started", css: "button", role: "button", nth: 0 };
  it("names the button in the summary and the steps", () => {
    const crash = error({ control });
    expect(summarize(crash)).toBe('Pressing "Get started": TypeError: x is undefined');
    expect(stepsFor(crash, undefined)).toContain('Press "Get started"');
    const dead = error({
      kind: "dead_control",
      category: "dead_button",
      message: '"Get started" does nothing when pressed',
      control,
    });
    expect(summarize(dead)).toBe('"Get started" does nothing when pressed');
    expect(stepsFor(dead, undefined).at(-1)).toBe("Nothing happens");
  });
  it("says when it was seen in the copy of the repo", () => {
    expect(stepsFor(error({ control, onCopy: true }), undefined).slice(0, 2)).toEqual([
      "Start the repo on your machine",
      "Open /a",
    ]);
  });
});

describe("grouping", () => {
  it("makes one group of the same broken file on many pages", () => {
    const groups = groupErrors([asset("https://e.com/a"), asset("https://e.com/b")], new Set());
    expect(groups).toHaveLength(1);
    expect(groups[0]!.errors).toHaveLength(2);
  });
  it("keeps different bugs apart and rates a key page higher", () => {
    const groups = groupErrors(
      [error(), error({ message: "TypeError: y is undefined", pageUrl: "https://e.com/b" })],
      new Set(["https://e.com/a"]),
    );
    expect(groups.map((group) => group.severity)).toEqual(["critical", "high"]);
  });
  it("follows Sentry when it puts two keys in one issue", () => {
    const groups = groupErrors([error(), asset("https://e.com/a")], new Set());
    const merged = mergeByIssue(groups, new Map(groups.map((group) => [group.key, "7"])));
    expect(merged).toHaveLength(1);
    expect(merged[0]!.errors[0]!.kind).toBe("uncaught");
    expect(mergeByIssue(groups, new Map())).toHaveLength(2);
  });
  it("describes problems in plain words", () => {
    expect(summarize(asset("https://e.com/a"))).toBe("/logo.png does not load (404)");
    expect(stepsFor(error(), undefined)[0]).toBe("Open https://e.com/a");
  });
  it("matches a production issue by its message, ignoring numbers", () => {
    expect(matchesUserIssue(error({ message: "Error: order 12 failed" }), "Error: order 99 failed")).toBe(true);
    expect(matchesUserIssue(error(), "TypeError: z is undefined")).toBe(false);
    expect(matchesUserIssue(asset("https://e.com/a"), "GET /logo.png 404")).toBe(false);
  });
});

describe("regression test check", () => {
  const good = `import { test, expect } from "@playwright/test";\ntest("a", async ({ page }) => { await page.goto(process.env.BASE_URL + "/"); await expect(page).toHaveTitle("x"); });`;
  it("accepts a real test", () => expect(regressionTestProblem(good)).toBeNull());
  it.each([
    ["no import", good.replace("@playwright/test", "vitest")],
    ["no assertion", good.replaceAll("expect(", "void(")],
    ["a skipped test", good.replace('test("a"', 'test.skip("a"')],
    ["a fixed address", good.replace("BASE_URL", "HOME")],
  ])("refuses %s", (_name, code) => expect(regressionTestProblem(code)).not.toBeNull());
});
