import { LIMITS } from "../../shared/types";
import rateLimiter from "@convex-dev/rate-limiter/test";
import workflow from "@convex-dev/workflow/test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";

// Node actions need the real services, so they stay out of these tests.
const modules = import.meta.glob(["../../convex/**/*.ts", "!../../convex/node/**"]);
const ME = "client-aaaaaaaaaaaaaaaaaaaa";
const OTHER = "client-bbbbbbbbbbbbbbbbbbbb";
const TOKEN = "sntrys_super_secret_token_value";

function setup() {
  const t = convexTest(schema, modules);
  workflow.register(t);
  rateLimiter.register(t);
  return t;
}
type T = ReturnType<typeof setup>;
const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof ConvexError) {
      const data =
        typeof error.data === "string"
          ? (JSON.parse(error.data) as { code: string })
          : (error.data as { code: string });
      return data.code;
    }
    throw error;
  }
  return "no error";
};
const addSite = (t: T, clientId = ME, url = "https://example.com/start") =>
  t.mutation(api.sites.createSite, { url, clientId });

beforeEach(() => {
  vi.useFakeTimers();
});

describe("sites", () => {
  it("returns the same site for the same browser and origin", async () => {
    const t = setup();
    const first = await addSite(t);
    expect(await addSite(t, ME, "example.com/other")).toBe(first);
    expect(await addSite(t, OTHER)).not.toBe(first);
    expect(await t.query(api.sites.listSites, { clientId: ME })).toHaveLength(1);
  });
  it.each(["http://localhost:3000", "http://169.254.169.254/latest", "ftp://e.com", "http://10.0.0.1", "nope"])(
    "refuses %s",
    async (url) => expect(await codeOf(addSite(setup(), ME, url))).toBe("bad_url"),
  );
  it("refuses a repo that is not on github.com", async () => {
    const work = setup().mutation(api.sites.createSite, {
      url: "https://e.com",
      repoUrl: "https://gitlab.com/a/b",
      clientId: ME,
    });
    expect(await codeOf(work)).toBe("bad_repo");
  });
  it("lets only the browser that added a site change it", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const calls = [
      t.mutation(api.sites.setRecheck, { siteId, schedule: "daily", clientId: OTHER }),
      t.mutation(api.sites.requestVerification, { siteId, clientId: OTHER }),
      t.mutation(api.sites.checkVerification, { siteId, clientId: OTHER }),
      t.mutation(api.sites.linkSentry, { siteId, clientId: OTHER, sentry: null }),
      t.mutation(api.audits.startAudit, { siteId, clientId: OTHER, mode: "watch" }),
    ];
    for (const call of calls) expect(await codeOf(call)).toBe("not_yours");
  });
  it("never returns a token or a client id", async () => {
    const t = setup();
    const siteId = await addSite(t);
    await t.mutation(api.sites.linkSentry, {
      siteId,
      clientId: ME,
      sentry: { org: "Acme", project: "web", token: TOKEN },
    });
    const { token } = await t.mutation(api.sites.requestVerification, { siteId, clientId: ME });
    const seen = JSON.stringify([
      await t.query(api.sites.getSite, { siteId, clientId: ME }),
      await t.query(api.sites.getSite, { siteId }),
      await t.query(api.sites.listSites, { clientId: ME }),
    ]);
    expect(seen).toContain("acme");
    for (const secret of [TOKEN, ME, token, "tokenRef"]) expect(seen).not.toContain(secret);
    await t.mutation(api.sites.linkSentry, { siteId, clientId: ME, sentry: null });
    expect(await t.run((ctx) => ctx.db.query("credentials").take(5))).toEqual([]);
  });
  it("limits how many sites one browser can add", async () => {
    const t = setup();
    for (let i = 0; i < 10; i++) await addSite(t, ME, `https://site${i}.com`);
    expect(await codeOf(addSite(t, ME, "https://one-too-many.com"))).toBe("rate_limited");
  });
});

describe("audits", () => {
  it("returns the running audit instead of starting a second one", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const first = await t.mutation(api.audits.startAudit, { siteId, clientId: ME, mode: "watch" });
    expect(await t.mutation(api.audits.startAudit, { siteId, clientId: ME, mode: "watch" })).toEqual(first);
    const bySlug = await t.query(api.audits.getAudit, { shareSlug: first.shareSlug });
    expect(bySlug).toMatchObject({ _id: first.auditId, status: "queued" });
  });
  it("asks for a repo before Heal", async () => {
    const t = setup();
    const siteId = await addSite(t);
    expect(await codeOf(t.mutation(api.audits.startAudit, { siteId, clientId: ME, mode: "heal" }))).toBe("no_repo");
  });
});

/** Writes one finished audit with the given bugs, on the pages it managed to open. */
async function finishAudit(
  t: T,
  siteId: Id<"sites">,
  bugs: string[],
  opened: string[],
  pressed?: string[],
): Promise<Id<"audits">> {
  const auditId = await t.run((ctx) =>
    ctx.db.insert("audits", {
      siteId,
      siteUrl: "https://example.com",
      origin: "https://example.com",
      mode: "watch",
      trigger: "manual",
      status: "grouping",
      shareSlug: crypto.randomUUID(),
      startedAt: Date.now(),
      pagesFound: 0,
      pagesProbed: 0,
      findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
      verifiedCount: 0,
      llmTokensUsed: 0,
    }),
  );
  const url = (bug: string) => `https://example.com/${bug}`;
  await t.mutation(internal.pipeline.saveMap, {
    auditId,
    origin: "https://example.com",
    robotsTxt: "",
    routes: opened.map((bug) => ({
      url: url(bug),
      path: `/${bug}`,
      formsCount: 0,
      source: "firecrawl" as const,
      isKey: false,
    })),
  });
  for (const bug of opened) {
    await t.mutation(internal.pipeline.savePage, {
      auditId,
      url: url(bug),
      outcome: "ok",
      message: "",
      level: "info",
      problemCount: 0,
    });
  }
  for (const page of pressed ?? []) {
    await t.mutation(internal.pipeline.setPressed, {
      auditId,
      url: url(page),
      complete: true,
      message: null,
      bad: false,
    });
  }
  await t.mutation(internal.pipeline.saveFindings, {
    auditId,
    findings: bugs.map((bug) => ({
      routeUrl: url(bug),
      findingKey: bug,
      severity: "high" as const,
      severityRank: 1,
      category: "crash" as const,
      summary: bug,
      message: bug,
      path: `/${bug}`,
      occurrences: 1,
      thirdParty: false,
      evidence: { steps: [], consoleLines: [] },
      reproTest: "",
      ...(pressed ? { control: "Get started" } : {}),
    })),
  });
  await t.mutation(internal.pipeline.finish, { auditId });
  return auditId;
}

describe("regressions between audits", () => {
  it("tracks a bug through fixed and back again", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const state = async () => (await t.query(api.audits.getRegressions, { siteId })).map((row) => row.state);
    const first = await finishAudit(t, siteId, ["a"], ["a"]);
    expect((await t.query(api.audits.getAudit, { auditId: first }))?.comparison).toMatchObject({ added: 1, fixed: 0 });
    expect(await t.query(api.sites.getSite, { siteId })).toMatchObject({ lastScore: 88 });
    await finishAudit(t, siteId, [], ["a"]);
    expect(await state()).toEqual(["fixed"]);
    const third = await finishAudit(t, siteId, ["a"], ["a"]);
    expect(await state()).toEqual(["reappeared"]);
    expect((await t.query(api.audits.getAudit, { auditId: third }))?.comparison).toMatchObject({
      reappeared: 1,
      added: 0,
    });
  });
  it("does not call a bug fixed until its page has been opened again", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const state = async () => (await t.query(api.audits.getRegressions, { siteId })).map((row) => row.state);
    await finishAudit(t, siteId, ["a"], ["a", "b"]);
    await finishAudit(t, siteId, [], ["b"]);
    expect(await state()).toEqual(["open"]);
    // The audit in between had no trace of the bug. It still has to be remembered.
    await finishAudit(t, siteId, [], ["a", "b"]);
    expect(await state()).toEqual(["fixed"]);
  });
  it("does not call a dead button fixed until it has been pressed again", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const state = async () => (await t.query(api.audits.getRegressions, { siteId })).map((row) => row.state);
    await finishAudit(t, siteId, ["a"], ["a"], ["a"]);
    await finishAudit(t, siteId, [], ["a"]);
    expect(await state()).toEqual(["open"]);
    await finishAudit(t, siteId, [], ["a"], ["a"]);
    expect(await state()).toEqual(["fixed"]);
  });
  it("marks a page when one of its buttons is broken, and shows every button", async () => {
    const t = setup();
    const auditId = await finishAudit(t, await addSite(t), [], ["a"]);
    const pageUrl = "https://example.com/a";
    await t.mutation(internal.pipeline.saveControls, {
      auditId,
      controls: [
        { pageUrl, label: "Menu", outcome: "works" },
        { pageUrl, label: "Get started", outcome: "dead", note: "Nothing happens" },
        { pageUrl: "https://example.com/unknown", label: "Lost", outcome: "works" },
      ],
    });
    const controls = await t.query(api.audits.listControls, { auditId });
    expect(controls.map((c) => [c.label, c.outcome])).toEqual([
      ["Menu", "works"],
      ["Get started", "dead"],
    ]);
    expect(await t.query(api.audits.listRoutes, { auditId })).toMatchObject([
      { probeStatus: "problem", problemCount: 1 },
    ]);
  });
  it("adds findings from Heal's copy to the ones it has, without repeats", async () => {
    const t = setup();
    const auditId = await finishAudit(t, await addSite(t), ["a"], ["a"]);
    const finding = (findingKey: string) => ({
      routeUrl: "https://example.com/a",
      findingKey,
      severity: "medium" as const,
      severityRank: 2,
      category: "dead_button" as const,
      summary: findingKey,
      message: findingKey,
      path: "/a",
      occurrences: 1,
      thirdParty: false,
      evidence: { steps: [], consoleLines: [] },
      control: "Go",
      reproTest: "",
    });
    await t.mutation(internal.pipeline.saveFindings, { auditId, findings: [finding("a"), finding("b")] });
    expect((await t.query(api.audits.getAudit, { auditId }))?.findingCounts).toMatchObject({ high: 1, medium: 1 });
    expect(await t.mutation(internal.pipeline.chooseFindings, { auditId })).toHaveLength(2);
  });
  it("puts everything in one report", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const auditId = await finishAudit(t, siteId, ["a"], ["a"]);
    const report = await t.action(api.reports.getAuditReport, { auditId });
    expect(report.findings).toHaveLength(1);
    expect(report.routes).toHaveLength(1);
    expect(report.steps.length).toBeGreaterThan(1);
  });
});

describe("security findings", () => {
  const leak = {
    routeUrl: "https://example.com/a",
    findingKey: "leak",
    severity: "critical" as const,
    severityRank: 0,
    category: "security" as const,
    summary: "/app.js sends every visitor a Stripe secret key (sk_live_…9fQ2)",
    message: "leak",
    path: "/app.js",
    occurrences: 1,
    thirdParty: false,
    evidence: { steps: [], consoleLines: [] },
    reproTest: "",
  };
  async function leaky(t: T, siteId: Id<"sites">, secured: boolean, findings: (typeof leak)[]) {
    const auditId = await finishAudit(t, siteId, ["a"], ["a"]);
    // finishAudit has ended the audit already, so it ends a second time with the leak in it.
    await t.run((ctx) => ctx.db.patch("audits", auditId, { status: "grouping" }));
    if (secured) await t.mutation(internal.pipeline.setSecured, { auditId });
    await t.mutation(internal.pipeline.saveFindings, { auditId, findings });
    await t.mutation(internal.pipeline.finish, { auditId });
    return auditId;
  }
  it("are shown to the browser that added the site and to nobody else", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const auditId = await leaky(t, siteId, true, [leak]);
    const mine = await t.query(api.audits.listFindings, { auditId, clientId: ME });
    expect(mine.map((f) => f.category)).toEqual(["security", "crash"]);
    const findingId = mine[0]!._id;
    expect(await t.query(api.audits.getFinding, { findingId, clientId: ME })).not.toBeNull();
    expect(await t.query(api.audits.getAudit, { auditId, clientId: ME })).toMatchObject({
      isOwner: true,
      score: 63,
      findingCounts: { critical: 1, high: 1 },
    });
    expect(await t.query(api.audits.getRegressions, { siteId, clientId: ME })).toHaveLength(2);
    expect(await t.query(api.sites.getSite, { siteId, clientId: ME })).toMatchObject({ lastScore: 63 });

    for (const clientId of [undefined, "someone-else-entirely-0001"]) {
      const who = clientId ? { clientId } : {};
      const seen = JSON.stringify([
        await t.query(api.audits.getAudit, { auditId, ...who }),
        await t.query(api.audits.listAudits, { siteId, ...who }),
        await t.query(api.audits.listFindings, { auditId, ...who }),
        await t.query(api.audits.getFinding, { findingId, ...who }),
        await t.query(api.audits.getRegressions, { siteId, ...who }),
        await t.query(api.sites.getSite, { siteId, ...who }),
        await t.query(api.audits.listRoutes, { auditId }),
        await t.query(api.audits.listSteps, { auditId, paginationOpts: { cursor: null, numItems: 100 } }),
        await t.action(api.reports.getAuditReport, { auditId }),
        await t.action(api.reports.getPatchDownloadUrl, { findingId, ...who }),
      ]);
      expect(seen).not.toMatch(/stripe|leak|"security"|"critical":1|score":63/i);
    }
  });
  it("count as fixed only when the check ran again", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const state = async () =>
      (await t.query(api.audits.getRegressions, { siteId, clientId: ME })).find((r) => r.findingKey === "leak")?.state;
    await leaky(t, siteId, true, [leak]);
    await leaky(t, siteId, false, []);
    expect(await state()).toBe("open");
    await leaky(t, siteId, true, []);
    expect(await state()).toBe("fixed");
  });
});

describe("patch budget", () => {
  it("is shared by everyone, so strangers cannot run up the bill", async () => {
    const t = setup();
    const siteId = await addSite(t);
    const auditId = await finishAudit(t, siteId, ["a"], []);
    const other = await finishAudit(t, siteId, ["a"], []);
    const left = (id: Id<"audits">) => t.query(internal.pipeline.patchBudget, { auditId: id });
    expect(await left(auditId)).toBe(LIMITS.llmTokensPerAudit);
    await t.mutation(internal.pipeline.addTokens, { auditId, tokens: 50_000 });
    expect(await left(auditId)).toBe(LIMITS.llmTokensPerAudit - 50_000);
    expect(await left(other)).toBe(LIMITS.llmTokensPerAudit);
    await t.mutation(internal.pipeline.addTokens, { auditId, tokens: LIMITS.llmTokensPerDay });
    expect(await left(other)).toBe(0);
  });
});
