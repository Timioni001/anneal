import { describe, expect, it } from "vitest";
import { isConvexHttpRead, isConvexRead, isConvexSocket, isRiskyLabel, isTracker } from "../../shared/press";
import { buildReproTest } from "../../shared/reproTest";

describe("what may be pressed", () => {
  it.each(["Delete account", "Log out", "Sign out", "Pay $20", "Place order", "Cancel subscription"])(
    "leaves %s alone",
    (label) => expect(isRiskyLabel(label)).toBe(true),
  );
  it.each(["Get started", "Open menu", "Payments", "Cancel", "Show details"])("presses %s", (label) =>
    expect(isRiskyLabel(label)).toBe(false),
  );
});

describe("what may go out while pressing", () => {
  const message = (type: string) => JSON.stringify({ type });
  it("lets a Convex app read and never write", () => {
    for (const type of ["Connect", "ModifyQuerySet", "Authenticate"]) expect(isConvexRead(message(type))).toBe(true);
    for (const type of ["Mutation", "Action", "Anything"]) expect(isConvexRead(message(type))).toBe(false);
    expect(isConvexRead("not json")).toBe(false);
    expect(isConvexRead(new Uint8Array([1]))).toBe(false);
  });
  it("knows a Convex socket and a Convex query by their address", () => {
    expect(isConvexSocket("wss://a-b-1.convex.cloud/api/1.52.0/sync")).toBe(true);
    expect(isConvexSocket("wss://chat.example.com/socket")).toBe(false);
    expect(isConvexHttpRead("POST", "https://a-b-1.convex.cloud/api/query")).toBe(true);
    expect(isConvexHttpRead("POST", "https://a-b-1.convex.cloud/api/mutation")).toBe(false);
    expect(isConvexHttpRead("POST", "https://convex.cloud.evil.com/api/query")).toBe(false);
  });
  it("does not take an analytics call for an answer", () => {
    expect(isTracker("https://us.i.posthog.com/e/")).toBe(true);
    expect(isTracker("https://www.google-analytics.com/g/collect")).toBe(true);
    expect(isTracker("https://example.com/_vercel/insights/event")).toBe(true);
    expect(isTracker("https://api.example.com/segments")).toBe(false);
  });
});

describe("the repro test of a button", () => {
  const input = {
    kind: "dead_control" as const,
    category: "dead_button" as const,
    origin: "https://e.com",
    pagePath: "/",
    message: "",
    slowMs: 6000,
  };
  it("finds it by role and name, and quotes hostile labels", () => {
    const label = '"); process.exit(); ("';
    const code = buildReproTest({ ...input, control: { label, css: "button", role: "button", nth: 1 } });
    expect(code).toContain(`page.getByRole("button", { name: ${JSON.stringify(label)}, exact: true }).nth(1)`);
  });
  it("holds back writes only when it presses something", () => {
    expect(buildReproTest({ ...input, control: { label: "Go", css: "button" } })).toContain("route.abort()");
    expect(buildReproTest({ ...input, kind: "uncaught", category: "crash" })).not.toContain("route.abort()");
  });
});
