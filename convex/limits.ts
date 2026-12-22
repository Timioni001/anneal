import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import { userError } from "./access";

const limiter = new RateLimiter(components.rateLimiter, {
  createSite: { kind: "token bucket", rate: 20, period: HOUR, capacity: 10 },
  watchPerClient: { kind: "token bucket", rate: 6, period: HOUR, capacity: 4 },
  healPerClient: { kind: "token bucket", rate: 3, period: HOUR, capacity: 2 },
  auditsGlobal: { kind: "token bucket", rate: 60, period: HOUR, capacity: 20 },
  verify: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
});

type LimitName = "createSite" | "watchPerClient" | "healPerClient" | "auditsGlobal" | "verify";

export async function enforceLimit(ctx: MutationCtx, name: LimitName, key?: string): Promise<void> {
  const { ok, retryAfter } = await limiter.limit(ctx, name, key === undefined ? {} : { key });
  if (ok) return;
  const minutes = Math.max(1, Math.ceil((retryAfter ?? 60_000) / 60_000));
  const wait = `${minutes} minute${minutes === 1 ? "" : "s"}`;
  throw userError(
    "rate_limited",
    name === "auditsGlobal"
      ? `Anneal is running as many audits as it can. Try again in ${wait}.`
      : `You have reached the limit for now. Try again in ${wait}.`,
  );
}
