import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { internal } from "../../convex/_generated/api";
import schema from "../../convex/schema";

const modules = import.meta.glob(["../../convex/**/*.ts", "!../../convex/node/**"]);
const OWNER = "client-aaaaaaaaaaaaaaaaaaaa";

it("lets only the owner send email, and only so many times", async () => {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  const auditId = await t.run(async (ctx) => {
    const siteId = await ctx.db.insert("sites", {
      url: "https://app.test",
      normalizedOrigin: "https://app.test",
      ownerVerified: true,
      verificationToken: "t",
      verificationStatus: "verified",
      clientId: OWNER,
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
  const claim = (clientId: string) => t.mutation(internal.sponsors.claim, { auditId, clientId, what: "email" });
  await expect(claim("client-bbbbbbbbbbbbbbbbbbbb")).rejects.toThrow(/not_yours/);
  for (let i = 0; i < 5; i++) await claim(OWNER);
  await expect(claim(OWNER)).rejects.toThrow(/rate_limited/);
});
