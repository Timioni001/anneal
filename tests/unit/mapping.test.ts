import { describe, expect, it } from "vitest";
import { filesFromStack, matchRepoFile, searchTerms } from "../../shared/context";
import { rankUrls } from "../../shared/ranking";
import { planRepo } from "../../shared/repoPlan";
import { parseRobots } from "../../shared/robots";
import { hasMetaToken } from "../../shared/verification";

describe("rankUrls", () => {
  const rank = (over: Partial<Parameters<typeof rankUrls>[0]> = {}) =>
    rankUrls({
      origin: "https://e.com",
      mapped: ["https://e.com/blog/a", "https://e.com/contact", "https://e.com/pricing", "https://other.com/x"],
      navLinks: ["/pricing"],
      sentryUrls: [],
      robots: parseRobots(""),
      limit: 40,
      ...over,
    });
  const paths = (result: ReturnType<typeof rank>) => result.kept.map((page) => new URL(page.url).pathname);

  it("puts home first, then nav, forms and the rest", () =>
    expect(paths(rank())).toEqual(["/", "/pricing", "/contact", "/blog/a"]));
  it("puts pages from the user's Sentry ahead of everything", () =>
    expect(paths(rank({ sentryUrls: ["https://e.com/checkout"] }))[0]).toBe("/checkout"));
  it("keeps to the limit", () => expect(rank({ limit: 2 }).kept).toHaveLength(2));
  it("drops files, sign-out links and private hosts", () =>
    expect(paths(rank({ mapped: ["/a.pdf", "/logout", "http://127.0.0.1/", "/ok"], navLinks: [] }))).toEqual([
      "/",
      "/ok",
    ]));
  it("counts what robots.txt blocks", () => {
    const result = rank({ robots: parseRobots("User-agent: *\nDisallow: /blog") });
    expect(result.blockedByRobots).toBe(1);
    expect(paths(result)).not.toContain("/blog/a");
  });
});

describe("planRepo", () => {
  const plan = (files: string[], manifest: object | null) =>
    planRepo(files, manifest && JSON.stringify(manifest), "/s.mjs");
  it("picks the package manager from the lockfile", () => {
    const result = plan(["package.json", "pnpm-lock.yaml"], { scripts: { dev: "vite", test: "vitest run" } });
    expect(result).toMatchObject({ ok: true, plan: { manager: "pnpm" } });
    expect(result.ok && result.plan.test).toMatch(/run test$/);
  });
  it("builds first when start serves a build", () =>
    expect(plan(["package.json"], { scripts: { build: "next build", start: "next start" } })).toMatchObject({
      plan: { start: "npm run build && npm run start" },
    }));
  it("ignores npm's placeholder test script", () =>
    expect(
      plan(["package.json"], { scripts: { start: "node .", test: 'echo "Error: no test specified" && exit 1' } }),
    ).toMatchObject({
      plan: { test: null },
    }));
  it("serves a plain HTML repo", () =>
    expect(plan(["index.html"], null)).toMatchObject({ plan: { install: null, manager: "none" } }));
  it("explains a repo it cannot start", () => {
    expect(plan(["README.md"], null).ok).toBe(false);
    expect(plan(["package.json"], { scripts: {} }).ok).toBe(false);
    expect(planRepo(["package.json"], "{", "/s").ok).toBe(false);
  });
});

describe("context for a fix", () => {
  it("reads repo files out of a stack", () =>
    expect(
      filesFromStack(
        [
          "TypeError: x",
          "    at f (http://localhost:5173/src/cart.js?t=1:12:3)",
          "    at g (webpack-internal:///./src/a.tsx:1:1)",
          "    at h (http://localhost/node_modules/react/index.js:1:1)",
        ].join("\n"),
      ),
    ).toEqual(["src/cart.js", "src/a.tsx"]));
  it("matches a served path to a repo file", () => {
    expect(matchRepoFile("load.js", ["static/load.js"])).toBe("static/load.js");
    expect(matchRepoFile("assets/index.js", ["a/index.js", "b/index.js"])).toBeNull();
  });
  it("searches for identifiers, not error boilerplate", () =>
    expect(searchTerms("TypeError: Cannot read properties of undefined (reading 'cartTotal')", "/checkout")).toEqual([
      "cartTotal",
      "checkout",
    ]));
});

describe("ownership meta tag", () => {
  it("accepts the tag in the head, in any attribute order", () => {
    expect(hasMetaToken(`<head><meta content="tok" name="anneal-verification"></head><body>`, "tok")).toBe(true);
    expect(hasMetaToken(`<head><meta name='anneal-verification' content='tok'/></head>`, "tok")).toBe(true);
  });
  it("refuses a wrong token, a comment and anything in the body", () => {
    const tag = `<meta name="anneal-verification" content="tok">`;
    expect(hasMetaToken(tag, "other")).toBe(false);
    expect(hasMetaToken(`<head><!-- ${tag} --></head>`, "tok")).toBe(false);
    expect(hasMetaToken(`<head></head><body>${tag}</body>`, "tok")).toBe(false);
  });
});
