import { describe, expect, it } from "vitest";
import { findingKey, fingerprint, normalizePath } from "../../shared/fingerprint";
import { normalizeMessage } from "../../shared/normalize";
import { diffRegressions } from "../../shared/regressions";
import { isAllowedByRobots, parseRobots } from "../../shared/robots";
import { healthScore } from "../../shared/score";
import { severityFor, worstSeverity } from "../../shared/severity";
import { isThirdParty } from "../../shared/site";

describe("robots.txt", () => {
  const allowed = (text: string, path: string) => isAllowedByRobots(parseRobots(text), `https://e.com${path}`);
  it("allows everything when empty", () => expect(allowed("", "/a")).toBe(true));
  it("obeys the * group", () => {
    const text = "User-agent: *\nDisallow: /admin # private\nAllow: /admin/public";
    expect(allowed(text, "/admin/users")).toBe(false);
    expect(allowed(text, "/admin/public")).toBe(true);
    expect(allowed(text, "/")).toBe(true);
  });
  it("prefers a group that names Anneal", () => {
    const text = "User-agent: *\nDisallow: /\n\nUser-agent: AnnealBot\nDisallow: /secret";
    expect(allowed(text, "/a")).toBe(true);
    expect(allowed(text, "/secret")).toBe(false);
  });
  it("shares rules between stacked agents", () =>
    expect(allowed("User-agent: x\nUser-agent: *\nDisallow: /a", "/a")).toBe(false));
  it("treats an empty Disallow as allow all", () => expect(allowed("User-agent: *\nDisallow:", "/a")).toBe(true));
  it("supports * and $", () => {
    const text = "User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?sort=";
    expect(allowed(text, "/files/a.pdf")).toBe(false);
    expect(allowed(text, "/files/a.pdf?x=1")).toBe(true);
    expect(allowed(text, "/list?sort=up")).toBe(false);
  });
  it("matches a hostile pattern quickly", () => {
    const start = Date.now();
    allowed(`User-agent: *\nDisallow: /${"*a".repeat(200)}$`, `/${"a".repeat(5000)}b`);
    expect(Date.now() - start).toBeLessThan(200);
  });
});

describe("fingerprints", () => {
  it("ignores what changes between visits", () => {
    expect(normalizeMessage("Uncaught TypeError: x 123 at https://e.com/a.js?v=9")).toBe("TypeError: x <n> at <url>");
    expect(findingKey("crash", "/orders/12", "Order 12 missing")).toBe(
      findingKey("crash", "/orders/99", "Order 99 missing"),
    );
  });
  it("separates category, path and message", () => {
    const base = findingKey("crash", "/a", "m");
    expect(findingKey("network", "/a", "m")).not.toBe(base);
    expect(findingKey("crash", "/b", "m")).not.toBe(base);
    expect(findingKey("crash", "/a", "n")).not.toBe(base);
  });
  it("stays the same across releases", () => {
    expect(fingerprint("crash", "/a/?q=1", "TypeError: 4")).toEqual(["crash", "/a", "TypeError: <n>"]);
    expect(findingKey("crash", "/", "TypeError: x")).toMatch(/^[0-9a-f]{20}$/);
  });
  it("replaces ids in paths", () =>
    expect(normalizePath("/u/3f2504e0-4f89-11d3-9a0c-0305e82c3301/posts/42/")).toBe("/u/:id/posts/:id"));
});

describe("severity", () => {
  const rate = (over: Partial<Parameters<typeof severityFor>[0]>) =>
    severityFor({ kind: "uncaught", isKeyPage: false, thirdParty: false, ...over });
  it("follows the rules in the brief", () => {
    expect(rate({ isKeyPage: true })).toBe("critical");
    expect(rate({})).toBe("high");
    expect(rate({ kind: "http_error", status: 404 })).toBe("high");
    expect(rate({ kind: "document_error", status: 503 })).toBe("high");
    expect(rate({ kind: "broken_link", status: 404 })).toBe("medium");
    expect(rate({ kind: "broken_asset", status: 404 })).toBe("medium");
    expect(rate({ kind: "slow" })).toBe("low");
    expect(rate({ kind: "mixed_content" })).toBe("low");
  });
  it("rates a dead button by its page, and a placeholder link low", () => {
    expect(rate({ kind: "dead_control", isKeyPage: true })).toBe("high");
    expect(rate({ kind: "dead_control" })).toBe("medium");
    expect(rate({ kind: "dead_control", isKeyPage: true, isLink: true })).toBe("low");
  });
  it("plays down third-party trouble", () => expect(rate({ kind: "http_error", thirdParty: true })).toBe("low"));
  it("takes the worst of a group", () => expect(worstSeverity(["low", "high", "medium"])).toBe("high"));
});

describe("health score", () => {
  it("starts at 100", () => expect(healthScore([])).toBe(100));
  it("subtracts by severity", () => expect(healthScore(["critical", "high", "medium", "low"])).toBe(56));
  it("never goes below 0", () => expect(healthScore(Array(9).fill("critical"))).toBe(0));
});

describe("regressions", () => {
  const f = (findingKey: string, sourcePath = "/") => ({ findingKey, sourcePath });
  it("sorts findings into new, fixed, reappeared and persisting", () => {
    const diff = diffRegressions({
      previous: [f("a"), f("b"), f("c", "/gone")],
      current: [f("b"), f("d"), f("e")],
      known: [
        { findingKey: "a", fixed: false },
        { findingKey: "b", fixed: false },
        { findingKey: "e", fixed: true },
      ],
      probedPaths: new Set(["/"]),
    });
    expect(diff).toEqual({ added: ["d"], fixed: ["a"], reappeared: ["e"], persisting: ["b"], unchecked: ["c"] });
  });
  it("calls everything new on the first audit", () =>
    expect(diffRegressions({ previous: [], current: [f("a")], known: [], probedPaths: new Set() }).added).toEqual([
      "a",
    ]));
});

it("tells a site's own hosts from other people's", () => {
  expect(isThirdParty("https://cdn.shop.co.uk/a.js", "https://www.shop.co.uk")).toBe(false);
  expect(isThirdParty("https://ads.example.net", "https://shop.co.uk")).toBe(true);
});
