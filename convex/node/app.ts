"use node";
import type { Sandbox } from "@daytonaio/sdk";
import { exec, execLong, HOME, RUN, shellQuote } from "./sandbox";

/** Starting and stopping the user's app inside a sandbox. */

export const APP_LOG = `${RUN}/app.log`;
const APP_PID = `${RUN}/app.pid`;
/** Keeps tools quiet, non-interactive and away from the user's own browser. */
const APP_ENV = "BROWSER=none NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 FORCE_COLOR=0 PORT=3000";

export const tail = (text: string, max = 3000): string => {
  const clean = text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").trim();
  return clean.length > max ? `…${clean.slice(-max)}` : clean;
};
export const lastLine = (text: string): string =>
  tail(text, 2000).split("\n").filter(Boolean).pop()?.slice(0, 200) ?? "";

export async function stopApp(sandbox: Sandbox): Promise<void> {
  // setsid gave the app its own process group, so this also stops what it spawned.
  await exec(
    sandbox,
    `if [ -s ${APP_PID} ]; then P=$(cat ${APP_PID}); kill -TERM -- -$P 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 -- -$P 2>/dev/null || break; sleep 0.2; done; kill -KILL -- -$P 2>/dev/null; rm -f ${APP_PID}; fi; true`,
  );
}

/** Starts the app from a clean process group and returns its local URL, or null if it never answers. */
export async function startApp(
  sandbox: Sandbox,
  start: string,
  timeoutMs: number,
  cwd = `${RUN}/repo`,
): Promise<string | null> {
  await stopApp(sandbox);
  await exec(
    sandbox,
    `cd ${shellQuote(cwd)}; : > ${APP_LOG}; env ${APP_ENV} setsid nohup bash -c ${shellQuote(start)} > ${APP_LOG} 2>&1 < /dev/null & echo $! > ${APP_PID}`,
  );
  const seconds = Math.max(5, Math.round(timeoutMs / 1000));
  const result = await execLong(sandbox, "wait", `node ${HOME}/waitForApp.mjs ${APP_LOG} ${seconds * 1000}`, {
    cwd: HOME,
    seconds: seconds + 5,
  });
  return /http:\/\/localhost:\d+/.exec(result.output)?.[0] ?? null;
}
