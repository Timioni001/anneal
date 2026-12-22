/**
 * Evolves an app on a running Convex deployment and prints what happens.
 *
 *   npm run check:evolve                                  the example shop
 *   npm run check:evolve -- https://github.com/owner/repo
 *
 * Exits 1 if the run fails or the winner is not proved.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "../convex/_generated/api";
import type { Speed } from "../shared/evolve";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const [repo] = process.argv.slice(2);
const deployment = process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL;
if (!deployment) {
  console.error("CONVEX_URL is not set. Run npx convex dev first.");
  process.exit(2);
}
const client = new ConvexHttpClient(deployment);
const clientId = process.env.ANNEAL_CLIENT_ID ?? `check-${randomUUID()}`;
const show = (speed: Speed) =>
  `first paint ${speed.fcp} ms, main content ${speed.lcp} ms, blocked ${speed.blocked} ms, ${Math.round(speed.bytes / 1024)} KB`;

async function main(): Promise<number> {
  const { shareSlug } = await client.mutation(api.evolution.startRun, { clientId, ...(repo ? { repo } : {}) });
  console.log(`Share link /e/${shareSlug}\n`);
  const printed = new Set<string>();
  for (;;) {
    const { run, versions } = (await client.query(api.evolution.getRun, { shareSlug }))!;
    const steps = await client.query(api.evolution.listRunSteps, { runId: run._id });
    for (const step of steps.reverse()) {
      if (printed.has(step._id)) continue;
      printed.add(step._id);
      const mark = step.level === "error" ? "x" : step.level === "warn" ? "!" : " ";
      console.log(`${new Date(step.at).toISOString().slice(11, 19)} ${mark} ${step.message}`);
    }
    if (run.status === "done" || run.status === "failed") {
      const count = (status: string) => versions.filter((version) => version.status === status).length;
      console.log(
        `\n${run.status}: ${versions.length - 1} versions, ${count("better") - 1} better, ${count("wandered")} wandered, ${count("rejected")} rejected, ${count("died")} died, ${count("empty")} empty`,
      );
      if (!run.proof) return 1;
      const { before, after, won, of, problem, tests } = run.proof;
      console.log(
        `before: ${show(before)}\nafter:  ${show(after)}\nwon ${won} of ${of}, tests ${tests}, ${problem ?? "nothing else changed"}`,
      );
      return problem ? 1 : 0;
    }
    await new Promise((done) => setTimeout(done, 2000));
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof ConvexError ? (error.data as { message?: string }).message : error);
    process.exit(1);
  },
);
