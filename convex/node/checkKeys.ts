"use node";
import { Firecrawl } from "@mendable/firecrawl-js";
import { v } from "convex/values";
import { z } from "zod";
import { internalAction } from "../_generated/server";
import { requireEnv } from "./errors";
import { FixConversation } from "./llm";
import { DAYTONA_PERMISSIONS } from "./sandbox";
import { searchIssues } from "./sentryApi";

const CHECKS: Record<string, () => Promise<string>> = {
  async firecrawl() {
    const usage = await new Firecrawl({ apiKey: requireEnv("FIRECRAWL_API_KEY") }).getCreditUsage();
    return `works, ${usage.remainingCredits} credits left`;
  },
  async daytona() {
    const base = process.env.DAYTONA_API_URL ?? "https://app.daytona.io/api";
    const response = await fetch(`${base}/api-keys/current`, {
      headers: { authorization: `Bearer ${requireEnv("DAYTONA_API_KEY")}` },
    });
    if (!response.ok) throw new Error(`Daytona answered ${response.status}`);
    const { permissions } = z.object({ permissions: z.array(z.string()) }).parse(await response.json());
    const missing = DAYTONA_PERMISSIONS.filter((name) => !permissions.includes(name));
    if (missing.length > 0) throw new Error(`the key lacks ${missing.join(", ")}`);
    return "works, with every permission it needs";
  },
  async sentry() {
    const project = requireEnv("SENTRY_FINDINGS_PROJECT");
    await searchIssues(requireEnv("SENTRY_ORG"), requireEnv("SENTRY_AUTH_TOKEN"), `project:${project}`, "date", 1);
    return "works";
  },
  async assemblyai() {
    let tokens = 0;
    const chat = new FixConversation(20_000, async (spent) => (tokens += spent));
    const answer = await chat.ask(
      "Bug: add(1, 2) returns -1. File add.js:\nexport const add = (a, b) => a - b;\nWrite the fix.",
      120_000,
    );
    if (!answer.ok) throw new Error(answer.reason);
    return `works, wrote a small patch with ${tokens} tokens`;
  },
};

/** npx convex run node/checkKeys:run. Tries every key for real and never prints one. */
export const run = internalAction({
  args: {},
  returns: v.record(v.string(), v.string()),
  handler: async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(CHECKS).map(async ([name, check]) => [
          name,
          await check().catch((error: Error) => `PROBLEM: ${error.message.slice(0, 300)}`),
        ]),
      ),
    ) as Record<string, string>,
});
