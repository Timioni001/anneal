import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import type { SealedCapsule } from "../../shared/seal";

const modules = import.meta.glob(["../../convex/**/*.ts", "!../../convex/node/**"]);
const setup = () => convexTest(schema, modules);

const sealed = (digest: string): SealedCapsule => ({
  capsule: {
    version: 1,
    category: "broken_access_control",
    target: { origin: "https://app.test", sandboxId: "sb_1", finishedAt: 1 },
    finding: { summary: "Ada read Ben's order", markerField: "email", maskedMarker: "b…@ben.test", place: "path" },
    replay: [{ act: "read", note: "Received Ben's email" }],
    nonce: digest,
    issuedAt: 2,
  },
  alg: "ML-DSA-65",
  digest,
  signature: "aa",
  publicKey: "bb",
});

async function anAudit(t: ReturnType<typeof setup>): Promise<Id<"audits">> {
  return await t.run(async (ctx) => {
    const siteId = await ctx.db.insert("sites", {
      url: "https://app.test",
      normalizedOrigin: "https://app.test",
      ownerVerified: true,
      verificationToken: "t",
      verificationStatus: "verified",
      clientId: "client-aaaaaaaaaaaaaaaaaaaa",
      createdAt: 1,
    });
    return await ctx.db.insert("audits", {
      siteId,
      siteUrl: "https://app.test",
      origin: "https://app.test",
      mode: "watch",
      trigger: "manual",
      status: "done",
      shareSlug: "slug",
      startedAt: 1,
      pagesFound: 0,
      pagesProbed: 0,
      findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
      verifiedCount: 0,
      llmTokensUsed: 0,
    });
  });
}

describe("signing key", () => {
  it("publishes only the public half, never the secret", async () => {
    const t = setup();
    expect(await t.query(api.capsules.publishedKey, {})).toBeNull();
    await t.mutation(internal.capsules.storeKey, { publicKey: "pub", secretKey: "sec", alg: "ML-DSA-65" });
    expect(await t.query(api.capsules.publishedKey, {})).toEqual({ publicKey: "pub", alg: "ML-DSA-65" });
    const internalKey = await t.query(internal.capsules.currentKey, {});
    expect(internalKey?.secretKey).toBe("sec");
  });

  it("keeps the first key when two audits make one at the same time", async () => {
    const t = setup();
    const first = { publicKey: "pub", secretKey: "sec", alg: "ML-DSA-65" };
    await t.mutation(internal.capsules.storeKey, first);
    const used = await t.mutation(internal.capsules.storeKey, { ...first, publicKey: "pub2", secretKey: "sec2" });
    expect(used).toEqual(first);
  });
});

describe("capsules", () => {
  it("saves a capsule and returns it by digest", async () => {
    const t = setup();
    const auditId = await anAudit(t);
    await t.mutation(internal.capsules.saveCapsule, {
      auditId,
      category: "broken_access_control",
      summary: "Ada read Ben's order",
      digest: "d1",
      sealed: sealed("d1"),
    });
    const got = await t.query(api.capsules.byDigest, { digest: "d1" });
    expect(got?.categoryName).toBe("Broken Access Control");
    expect(got?.sealed.digest).toBe("d1");
    expect(await t.query(api.capsules.byDigest, { digest: "missing" })).toBeNull();
  });

  it("does not store the same digest twice", async () => {
    const t = setup();
    const auditId = await anAudit(t);
    const save = () =>
      t.mutation(internal.capsules.saveCapsule, {
        auditId,
        category: "data_exposure",
        summary: "x",
        digest: "same",
        sealed: sealed("same"),
      });
    const first = await save();
    const second = await save();
    expect(first).toBe(second);
    const owner = "client-aaaaaaaaaaaaaaaaaaaa";
    expect(await t.query(api.capsules.forAudit, { auditId, clientId: owner })).toHaveLength(1);
    // A different browser sees none: capsules come from owner-only security findings.
    expect(await t.query(api.capsules.forAudit, { auditId, clientId: "client-zzzzzzzzzzzzzzzzzzzz" })).toHaveLength(0);
    expect(await t.query(api.capsules.forAudit, { auditId })).toHaveLength(0);
  });
});
