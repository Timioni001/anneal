/**
 * Runs inside the Heal sandbox: node waitForApp.mjs <log file> <timeout ms>
 * Prints the local URL once the app answers, or exits 1.
 */
import { readFileSync } from "node:fs";
import http from "node:http";

const [logFile, timeout] = [process.argv[2]!, Number(process.argv[3])];
const COMMON_PORTS = [3000, 5173, 8080, 4173, 4321, 4200, 8000, 5000, 1234, 3001];

function answers(host: string, port: number): Promise<boolean> {
  return new Promise((done) => {
    const request = http.get({ host, port, path: "/", timeout: 10_000 }, (response) => {
      response.resume();
      done(true);
    });
    request.on("error", () => done(false));
    request.on("timeout", () => {
      request.destroy();
      done(false);
    });
  });
}

const deadline = Date.now() + timeout;
while (Date.now() < deadline) {
  let log = "";
  try {
    log = readFileSync(logFile, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
  } catch {
    // The app has not written anything yet.
  }
  const announced = [
    ...log.matchAll(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/g),
    ...log.matchAll(/\bport:?\s+(\d{2,5})\b/gi),
  ].map((m) => Number(m[1]));
  for (const port of new Set([...announced, ...COMMON_PORTS])) {
    // Dev servers bind IPv4 or IPv6. "localhost" in the browser covers both.
    if ((await answers("127.0.0.1", port)) || (await answers("::1", port))) {
      process.stdout.write(`http://localhost:${port}`);
      process.exit(0);
    }
  }
  await new Promise((done) => setTimeout(done, 700));
}
process.exit(1);
