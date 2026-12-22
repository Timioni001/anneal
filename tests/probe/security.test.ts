import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RawError } from "../../shared/types";
import { makeWork, runProbe, verdict } from "./run";
import { startBrokenSite, type Site } from "./site";

const work = makeWork();
let site: Site;
let lines: Record<string, unknown>[] = [];
let leaks: RawError[] = [];
let asked: string[] = [];

beforeAll(async () => {
  site = await startBrokenSite();
  const urls = ["/shop", "/clean"].map((path) => site.origin + path);
  const plain = await runProbe(site, work, "plain", { urls });
  expect(plain.filter((line) => /^secur/.test(line.type as string))).toEqual([]);
  asked = site.seen.map((request) => request.url);
  lines = await runProbe(site, work, "secure", { urls, secure: true });
  leaks = lines.flatMap((line) => (line.type === "security" ? [line.error as RawError] : []));
}, 60_000);
afterAll(() => site.close());

describe("security check", () => {
  it("finds what a site gives away, and nothing that is public on purpose", () => {
    expect(leaks.map((e) => e.message.replace(/….{4}\)/, "…)")).sort()).toEqual(
      [
        "/admin opens without signing in",
        "/api/people sends 3 people's email, phone to visitors who are not signed in",
        "/shop.js sends every visitor a Stripe secret key (sk_live_…)",
        "/shop.js sends every visitor a Supabase service role key (eyJ…)",
        "Any script on the page can read the sign-in cookie session",
        "Any website can read /api/people as the visitor who is signed in",
        "Anyone can open /.env. It holds the server's settings, including DATABASE_URL",
      ].sort(),
    );
    expect(lines).toContainEqual({ type: "secured", complete: true });
  });
  it("never writes down a secret or a person's data", () => {
    const written = JSON.stringify(lines);
    for (const secret of site.secrets) expect(written).not.toContain(secret);
    expect(written).not.toMatch(/mail\.test|\+4420|postgres:/);
  });
  it("asks for nothing extra on a site nobody has verified", () => {
    expect(asked.some((url) => /env|git|admin/.test(url))).toBe(false);
  });
  it("only reads", () => {
    expect(site.seen.every((request) => request.method === "GET")).toBe(true);
  });
  it("has tests that fail while the problem exists, pass once it is fixed and never print a secret", async () => {
    const broken = await verdict(site, work, leaks);
    expect(broken.text).toMatch(/7 failed/);
    expect(broken.assertions).toBe(7);
    for (const secret of site.secrets) expect(broken.text).not.toContain(secret);
    expect(broken.text).not.toMatch(/mail\.test|\+4420|postgres:/);
    site.fix();
    expect((await verdict(site, work, leaks)).text).toMatch(/7 passed/);
  }, 60_000);
});
