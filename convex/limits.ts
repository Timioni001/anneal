import { LIMITS } from "../shared/types";
import { calculateRateLimit, HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { userError } from "./access";

const limiter = new RateLimiter(components.rateLimiter, {
  createSite: { kind: "token bucket", rate: 20, period: HOUR, capacity: 10 },
  watchPerClient: { kind: "token bucket", rate: 6, period: HOUR, capacity: 4 },
  healPerClient: { kind: "token bucket", rate: 3, period: HOUR, capacity: 2 },
  auditsGlobal: { kind: "token bucket", rate: 60, period: HOUR, capacity: 20 },
  // Few at once, so the check against the daily total cannot be outrun.
  healGlobal: { kind: "token bucket", rate: 1, period: HOUR, capacity: 6 },
  runPerClient: { kind: "token bucket", rate: 3, period: HOUR, capacity: 3 },
  runsGlobal: { kind: "token bucket", rate: 3, period: HOUR, capacity: 8 },
  patchTokens: { kind: "token bucket", rate: LIMITS.llmTokensPerDay, period: 24 * HOUR },
  // Both spend the operator's money, and email reaches people outside Anneal.
  emailPerClient: { kind: "token bucket", rate: 5, period: HOUR, capacity: 5 },
  emailsGlobal: { kind: "token bucket", rate: 20, period: HOUR, capacity: 20 },
  voicePerClient: { kind: "token bucket", rate: 5, period: HOUR, capacity: 5 },
  voicesGlobal: { kind: "token bucket", rate: 20, period: HOUR, capacity: 20 },
  verify: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
});

type LimitName =
  | "createSite"
  | "watchPerClient"
  | "healPerClient"
  | "auditsGlobal"
  | "healGlobal"
  | "verify"
  | "runPerClient"
  | "runsGlobal"
  | "emailPerClient"
  | "emailsGlobal"
  | "voicePerClient"
  | "voicesGlobal";

/** Limits that everybody shares. */
const BUSY = {
  auditsGlobal: "audits",
  healGlobal: "Heal audits",
  runsGlobal: "evolutions",
  emailsGlobal: "emails",
  voicesGlobal: "briefings",
};

export async function enforceLimit(ctx: MutationCtx, name: LimitName, key?: string): Promise<void> {
  const { ok, retryAfter } = await limiter.limit(ctx, name, key === undefined ? {} : { key });
  if (ok) return;
  const minutes = Math.max(1, Math.ceil((retryAfter ?? 60_000) / 60_000));
  const wait = `${minutes} minute${minutes === 1 ? "" : "s"}`;
  throw userError(
    "rate_limited",
    name in BUSY
      ? `Anneal is running as many ${BUSY[name as keyof typeof BUSY]} as it can. Try again in ${wait}.`
      : `You have reached the limit for now. Try again in ${wait}.`,
  );
}

/** How many tokens everyone together may still spend on patches today. */
export async function patchTokensLeft(ctx: QueryCtx): Promise<number> {
  const { value, ts, config } = await limiter.getValue(ctx, "patchTokens");
  return Math.max(0, calculateRateLimit({ value, ts }, config, Date.now(), 0).value);
}

/** Counts what a patch cost, also when it went over. */
export async function spendPatchTokens(ctx: MutationCtx, tokens: number): Promise<void> {
  await limiter.limit(ctx, "patchTokens", { count: Math.min(tokens, LIMITS.llmTokensPerDay), reserve: true });
}
