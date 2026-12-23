/**
 * Runs Anneal's real backend on this machine for filming: npx tsx video/demo/tools/stage.ts
 *
 * The repo's own test harness supplies the sandbox machine (this container) and the error inbox. The crawler below
 * replaces Firecrawl with one that really fetches the target, so every page title and link on screen is true.
 * No model is configured, so nothing scripted can appear.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServices } from "../../../tests/harness/services";
import { startRelay } from "./relay";

const PORT = 4010;
const CRAWLER = 4011;
const RELAY = 4012;
const relay = process.env.HTTPS_PROXY && process.env.RELAY_CERTS;
if (relay) startRelay(RELAY, process.env.SHOP_HOST!, relay);
const env = { ...process.env, CONVEX_AGENT_MODE: "anonymous" };
const services = await startServices(PORT, []);

function read(url: string) {
  const got = spawnSync("curl", ["-sL", "-m", "20", "-w", "\n%{http_code}", url], { encoding: "utf8" }).stdout;
  const cut = got.lastIndexOf("\n");
  const body = got.slice(0, cut);
  const links = [...body.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => new URL(m[1]!, url).href);
  const title = /<title>([^<]*)/.exec(body)?.[1] ?? "";
  return {
    links,
    json: { title, links, forms: [...body.matchAll(/<form/g)].map(() => ({ purpose: "form" })) },
    metadata: { title, sourceURL: url, statusCode: Number(got.slice(cut + 1)) },
  };
}
const jobs = new Map<string, string[]>();
const crawler = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const input = JSON.parse(body || "{}") as { url: string; urls: string[] };
    const send = (value: unknown) =>
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
    const path = request.url!;
    if (path === "/v2/map") return send({ success: true, links: [input.url, ...read(input.url).links].map((url) => ({ url })) });
    if (path === "/v2/scrape") return send({ success: true, data: read(input.url) });
    if (path === "/v2/batch/scrape") {
      const id = randomUUID();
      jobs.set(id, input.urls);
      return send({ success: true, id, url: `http://127.0.0.1:${CRAWLER}/v2/batch/scrape/${id}` });
    }
    const urls = jobs.get(path.split("/").pop()!) ?? [];
    return send({
      success: true, status: "completed", completed: urls.length, total: urls.length, creditsUsed: urls.length,
      expiresAt: new Date().toISOString(), next: null, data: urls.map(read),
    });
  });
});
await new Promise<void>((done) => crawler.listen(CRAWLER, "127.0.0.1", done));

const dev = spawn("npx", ["convex", "dev", "--typecheck", "disable", "--tail-logs", "disable"], { env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
const stop = () => {
  services.close();
  try { process.kill(-dev.pid!, "SIGTERM"); } catch { /* already stopped */ }
};
process.on("exit", stop);
process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
await new Promise<void>((done, fail) => {
  let output = "";
  const on = (chunk: Buffer) => { output += chunk.toString(); if (output.includes("functions ready")) done(); };
  dev.stdout.on("data", on);
  dev.stderr.on("data", on);
  dev.on("exit", () => fail(new Error(output)));
});

const base = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "stage-"));
writeFileSync(join(dir, "env"), Object.entries({
  FIRECRAWL_API_KEY: "fc-local", FIRECRAWL_API_URL: `http://127.0.0.1:${CRAWLER}`,
  DAYTONA_API_KEY: "local", DAYTONA_API_URL: `${base}/daytona/api`,
  SENTRY_DSN: `http://local@127.0.0.1:${PORT}/1`, SENTRY_API_URL: base, SENTRY_AUTH_TOKEN: "local", SENTRY_ORG: "local", SENTRY_FINDINGS_PROJECT: "findings",
  ...(process.env.HTTPS_PROXY ? { HTTPS_PROXY: relay ? `http://127.0.0.1:${RELAY}` : process.env.HTTPS_PROXY } : {}), NO_PROXY: "127.0.0.1,localhost",
}).map(([k, v]) => `${k}=${v}`).join("\n"));
const set = spawnSync("npx", ["convex", "env", "set", "--force", "--from-file", join(dir, "env")], { env, encoding: "utf8" });
spawnSync("npx", ["convex", "env", "remove", "ANTHROPIC_API_KEY"], { env });
rmSync(dir, { recursive: true });
if (set.status !== 0) throw new Error(set.stderr);
console.log("stage ready");
await new Promise(() => {});
