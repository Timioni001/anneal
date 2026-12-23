import { describe, expect, it } from "vitest";
import { leakedValue } from "../../shared/proofCapsule";
import { buildSecurityCapsule, securityCapsuleCategory } from "../../shared/securityCapsule";
import type { RawError } from "../../shared/types";

const base = (over: Partial<RawError>): RawError => ({
  kind: "leaked_secret",
  category: "security",
  pageUrl: "https://app.test/",
  path: "/assets/app.js",
  message: "/assets/app.js sends every visitor a Stripe key (sk_live_…abcd)",
  thirdParty: false,
  exchange: { method: "GET", url: "https://app.test/assets/app.js", status: 200 },
  ...over,
});

describe("securityCapsuleCategory", () => {
  it("maps each sealed security kind", () => {
    expect(securityCapsuleCategory("leaked_secret")).toBe("secrets_exposure");
    expect(securityCapsuleCategory("exposed_file")).toBe("secrets_exposure");
    expect(securityCapsuleCategory("exposed_data")).toBe("data_exposure");
    expect(securityCapsuleCategory("readable_cookie")).toBe("data_exposure");
    expect(securityCapsuleCategory("open_cors")).toBe("open_cors");
    expect(securityCapsuleCategory("open_admin")).toBe("open_admin");
  });

  it("returns null for a non-security kind", () => {
    expect(securityCapsuleCategory("uncaught")).toBeNull();
  });
});

describe("buildSecurityCapsule", () => {
  it("builds a capsule with repeatable steps and the first step's request", () => {
    const capsule = buildSecurityCapsule(base({}), "https://app.test", "sb_1", 1000, "n1");
    expect(capsule).not.toBeNull();
    expect(capsule!.category).toBe("secrets_exposure");
    expect(capsule!.target).toEqual({ origin: "https://app.test", sandboxId: "sb_1", finishedAt: 1000 });
    expect(capsule!.replay.length).toBeGreaterThan(0);
    expect(capsule!.replay[0]!.method).toBe("GET");
    expect(capsule!.replay[0]!.url).toBe("https://app.test/assets/app.js");
    expect(capsule!.nonce).toBe("n1");
  });

  it("names the exposed fields for a data-exposure finding", () => {
    const capsule = buildSecurityCapsule(
      base({
        kind: "exposed_data",
        message: "An answer before sign-in holds email, phone",
        security: { fields: ["email", "phone"] },
      }),
      "https://app.test",
      "sb_1",
      1,
      "n2",
    );
    expect(capsule!.category).toBe("data_exposure");
    expect(capsule!.finding.markerField).toBe("email, phone");
  });

  it("returns null for a kind that is not a sealed category", () => {
    expect(buildSecurityCapsule(base({ kind: "slow", category: "slow" }), "o", "s", 1, "n")).toBeNull();
  });

  it("keeps the masked secret, and never a raw one, in the capsule", () => {
    const capsule = buildSecurityCapsule(base({}), "https://app.test", "sb_1", 1, "n");
    // The masked hint is fine; a raw key would be caught by the seal safety net.
    expect(leakedValue(capsule!, ["sk_live_51Habcdefghrealsecret"])).toBeNull();
    expect(capsule!.finding.summary).toContain("sk_live_…abcd");
  });
});
