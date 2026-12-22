import type { ControlTarget } from "./press";
import { FOREIGN_ORIGIN } from "./grouping";
import { TURNED_AWAY } from "./security";
import type { Category, RawErrorKind, SecurityDetail } from "./types";
import { normalizeMessage } from "./normalize";

export interface ReproInput {
  kind: RawErrorKind;
  category: Category;
  origin: string;
  /** Path of the page to open. */
  pagePath: string;
  message: string;
  /** Failing URL for link, asset and request problems. */
  resourceUrl?: string;
  slowMs: number;
  /** Set when the problem only shows after pressing this control. */
  control?: ControlTarget;
  security?: SecurityDetail;
}

const q = (value: string): string => JSON.stringify(value).replace(/\u2028|\u2029/g, " ");

/** Same-origin resources are written as paths, so the test also runs against a local copy. */
function relative(resourceUrl: string, origin: string): string {
  const url = new URL(resourceUrl, origin);
  return url.origin === new URL(origin).origin ? url.pathname + url.search : url.toString();
}

const OPEN = `  await page.goto(BASE_URL + PAGE, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(500);`;

const locator = (control: ControlTarget): string =>
  control.role && control.nth !== undefined
    ? `page.getByRole(${q(control.role)}, { name: ${q(control.label)}, exact: true }).nth(${control.nth})`
    : `page.locator(${q(control.css)})`;

/** A missing control is an error and not a failed check: it neither proves the bug nor the fix. */
const find = (control: ControlTarget): string => `  const control = ${locator(control)};
  await control.waitFor({ timeout: 10_000 }).catch(() => {
    throw new Error(${q(`"${control.label}" is not on the page`)});
  });`;

/** Pressing must be as safe in the test as it was in the audit. */
const HOLD = `  // Nothing is saved or sent: only requests that read go through.
  await page.route("**/*", (route) => {
    const request = route.request();
    const reads = ["GET", "HEAD", "OPTIONS"].includes(request.method());
    const convexQuery = /\\.convex\\.cloud\\/api\\/query(_at_ts|_ts)?$/.test(request.url());
    return reads || convexQuery ? route.continue() : route.abort();
  });
  await page.routeWebSocket(/\\/api\\/\\d[\\w.-]*\\/sync$/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (/"type":"(Connect|ModifyQuerySet|Authenticate|Event)"/.test(String(message))) server.send(message);
    });
  });
`;

function body(input: ReproInput): { name: string; lines: string } {
  // The page is opened, and the control pressed when there is one.
  const open = input.control
    ? `${OPEN}\n${find(input.control)}\n  await control.click();\n  await page.waitForTimeout(2000);`
    : OPEN;
  const resource = input.resourceUrl ? relative(input.resourceUrl, input.origin) : "/";
  switch (input.kind) {
    case "uncaught":
    case "console": {
      const listen =
        input.kind === "uncaught"
          ? `  page.on("pageerror", (error) => seen.push(error.name + ": " + error.message));`
          : `  page.on("console", (line) => {
    if (line.type() === "error") seen.push(line.text());
  });`;
      return {
        name: input.kind === "uncaught" ? "throws no uncaught error" : "logs no error",
        lines: `  const BUG = ${q(normalizeMessage(input.message))};
  const normalize = (text) =>
    text
      .replace(/^(Uncaught\\s+)?(\\(in promise\\)\\s+)?/i, "")
      .replace(/\\bhttps?:\\/\\/[^\\s"'<>)]+/gi, "<url>")
      .replace(/\\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\b/gi, "<uuid>")
      .replace(/\\b[0-9a-f]{12,}\\b/gi, "<hash>")
      .replace(/\\d+/g, "<n>")
      .replace(/\\s+/g, " ")
      .trim()
      .slice(0, 300);
  const seen = [];
${listen}
${open}
  expect(seen.filter((text) => normalize(text) === BUG)).toEqual([]);`,
      };
    }
    case "dead_control": {
      const control = input.control!;
      return {
        name: `answers when "${control.label}" is pressed`,
        lines: `  const answers = [];
  const before = new Set();
  let pressed = false;
  page.on("request", (request) => {
    const url = request.url().split("?")[0];
    if (!pressed) before.add(url);
    else if (!before.has(url)) answers.push("request to " + url);
  });
  page.on("dialog", (dialog) => (answers.push("dialog"), dialog.dismiss()));
  for (const event of ["popup", "download", "filechooser"]) page.on(event, () => answers.push(event));
  await page.addInitScript(() => {
    window.answers = [];
    const watch = (owner, name) => {
      const original = owner?.[name];
      if (original) owner[name] = function (...args) { window.answers.push(name); return original.apply(this, args); };
    };
    watch(window.Clipboard?.prototype, "writeText");
    watch(Storage.prototype, "setItem");
    watch(Element.prototype, "scrollIntoView");
    watch(window, "scrollTo");
    watch(HTMLMediaElement.prototype, "play");
  });
${OPEN}
${find(control)}
  await control.hover();
  await page.evaluate(async () => {
    // Parts of the page that change by themselves do not count as an answer.
    const busy = new Set();
    let pressed = false;
    new MutationObserver((records) => {
      for (const { target } of records) {
        if (!pressed) busy.add(target);
        else if (!busy.has(target)) window.answers.push("the page changed");
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    await new Promise((done) => setTimeout(done, 1000));
    window.answers.length = 0;
    pressed = true;
  });
  const address = () => page.url().replace(/#$/, "");
  const start = address();
  pressed = true;
  await control.click();
  await page.waitForTimeout(2000);
  if (address() !== start) answers.push("the address changed");
  answers.push(...(await page.evaluate(() => window.answers ?? []).catch(() => ["navigation"])));
  expect(answers, ${q(`"${control.label}" does nothing`)}).not.toEqual([]);`,
      };
    }
    case "document_error":
      return {
        name: "loads without an error status",
        lines: `  const response = await page.goto(BASE_URL + PAGE, { waitUntil: "domcontentloaded" });
  expect(response?.status() ?? 0).toBeLessThan(400);
  expect(response?.status() ?? 0).toBeGreaterThan(0);`,
      };
    case "broken_link":
      return {
        name: "has no dead link",
        lines: `  const target = new URL(${q(resource)}, BASE_URL).href;
${OPEN}
  const links = await page.locator("a[href]").evaluateAll((all) => all.map((a) => a.href.split("#")[0]));
  const same = (a, b) => a.replace(/\\/$/, "") === b.replace(/\\/$/, "");
  if (links.some((href) => same(href, target))) {
    const response = await page.request.get(target);
    expect(response.status(), target).toBeLessThan(400);
  }`,
      };
    case "broken_asset":
      return {
        name: "loads every image and file it asks for",
        lines: `  const target = new URL(${q(resource)}, BASE_URL).href;
  const broken = [];
  page.on("response", (response) => {
    if (response.url() === target && response.status() >= 400) broken.push(response.status() + " " + target);
  });
  page.on("requestfailed", (request) => {
    if (request.url() === target && request.failure()?.errorText !== "net::ERR_ABORTED") {
      broken.push(request.failure()?.errorText + " " + target);
    }
  });
${OPEN}
  const images = await page.locator("img").evaluateAll((all) =>
    all.filter((img) => img.complete && img.currentSrc && img.naturalWidth === 0).map((img) => img.currentSrc),
  );
  broken.push(...images.filter((src) => src === target));
  expect(broken).toEqual([]);`,
      };
    case "http_error":
    case "request_failed":
      return {
        name: "gets a good answer from every request",
        lines: `  const target = new URL(${q(resource)}, BASE_URL);
  const same = (url) => {
    const other = new URL(url);
    return other.origin === target.origin && other.pathname === target.pathname;
  };
  const failures = [];
  page.on("response", (response) => {
    if (same(response.url()) && response.status() >= 400) failures.push(response.status() + " " + response.url());
  });
  page.on("requestfailed", (request) => {
    if (same(request.url()) && request.failure()?.errorText !== "net::ERR_ABORTED") {
      failures.push(request.failure()?.errorText + " " + request.url());
    }
  });
${open}
  expect(failures).toEqual([]);`,
      };
    case "leaked_secret":
      return {
        name: "sends no secret key to visitors",
        // The test names the file and never prints the key.
        lines: `  const SECRET = new RegExp(${q(input.security?.pattern ?? "$^")}, "g");
  const counts = (key) => ${
    input.security?.serviceRole
      ? 'Buffer.from(key.split(".")[1], "base64url").toString().includes("service_role")'
      : "new Set(key).size >= 10"
  };
  const reads = [];
  page.on("response", (response) => {
    if (["document", "script", "xhr", "fetch"].includes(response.request().resourceType())) {
      reads.push(response.text().then((text) => [response.url(), text], () => ["", ""]));
    }
  });
${OPEN}
  const files = (await Promise.all(reads)).filter(([, text]) => (text.match(SECRET) ?? []).some(counts));
  expect(files.map(([url]) => url)).toEqual([]);`,
      };
    case "exposed_file":
      return {
        name: `does not serve ${resource}`,
        lines: `  const response = await page.request.get(new URL(${q(resource)}, BASE_URL).href);
  const text = response.ok() ? await response.text() : "";
  // Many apps answer an unknown address with their home page. That gives nothing away.
  const exposed = !/^\\s*<|<html|<!doctype/i.test(text) && /^\\[core\\]|^(export\\s+)?[A-Z][A-Z0-9_]{2,}\\s*=/m.test(text);
  expect(exposed, "the file opens").toBe(false);`,
      };
    case "exposed_data":
      return {
        name: "sends nobody's private data",
        lines: `  const target = new URL(${q(resource)}, BASE_URL);
  const FIELDS = ${JSON.stringify(input.security?.fields ?? [])};
  const holds = (value) =>
    Array.isArray(value)
      ? value.some(holds)
      : value !== null && typeof value === "object" && (FIELDS.every((field) => value[field]) || Object.values(value).some(holds));
  const answers = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === target.origin && url.pathname === target.pathname) answers.push(response.json().catch(() => null));
  });
${OPEN}
  expect((await Promise.all(answers)).some(holds), "private fields in the answer: " + FIELDS.join(", ")).toBe(false);`,
      };
    case "readable_cookie":
      return {
        name: "keeps the sign-in cookie away from scripts",
        lines: `  const NAME = ${q(input.security?.cookie ?? "")};
${OPEN}
  const cookies = await page.context().cookies();
  expect(cookies.filter((cookie) => cookie.name === NAME && !cookie.httpOnly).map((cookie) => cookie.name)).toEqual([]);`,
      };
    case "open_cors":
      return {
        name: "does not let other sites read its answers",
        lines: `  const origin = ${q(FOREIGN_ORIGIN)};
  const response = await page.request.get(new URL(${q(resource)}, BASE_URL).href, { headers: { origin } });
  const headers = response.headers();
  const open = headers["access-control-allow-origin"] === origin && headers["access-control-allow-credentials"] === "true";
  expect(open, "any site may read this with the visitor's cookies").toBe(false);`,
      };
    case "open_admin":
      return {
        name: "asks who you are first",
        lines: `  const target = new URL(${q(resource)}, BASE_URL);
  const response = await page.goto(target.href, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const text = await page.locator("body").innerText();
  const open =
    response.ok() &&
    new URL(page.url()).pathname === target.pathname &&
    !${TURNED_AWAY.toString()}.test(text) &&
    (await page.locator("main, body").locator("table, input, button, select").count()) > 0;
  expect(open, "the page opens without signing in").toBe(false);`,
      };
    case "mixed_content":
      return {
        name: "asks for nothing over plain http",
        lines: `  const insecure = [];
  page.on("request", (request) => {
    if (request.url().startsWith("http://") && !/^http:\\/\\/(localhost|127\\.)/.test(request.url())) {
      insecure.push(request.url());
    }
  });
${OPEN}
  const inMarkup = await page
    .locator("img[src^='http:'], script[src^='http:'], iframe[src^='http:'], link[rel='stylesheet'][href^='http:']")
    .evaluateAll((all) => all.map((el) => el.getAttribute("src") ?? el.getAttribute("href")));
  expect([...insecure, ...inMarkup]).toEqual([]);`,
      };
    case "slow":
      return {
        name: `loads within ${input.slowMs / 1000} seconds`,
        lines: `  const started = Date.now();
  await page.goto(BASE_URL + PAGE, { waitUntil: "load", timeout: 45_000 });
  expect(Date.now() - started).toBeLessThan(${input.slowMs});`,
      };
  }
}

/** A standalone Playwright test that fails while the bug exists and passes once it is gone. */
export function buildReproTest(input: ReproInput): string {
  const { name, lines } = body(input);
  return `// Run it: npx playwright test
// Point it somewhere else: BASE_URL=http://localhost:3000 npx playwright test
import { test, expect } from "@playwright/test";

const BASE_URL = (process.env.BASE_URL || ${q(input.origin)}).replace(/\\/$/, "");
const PAGE = ${q(input.pagePath)};

test(${q(`${input.pagePath} ${name}`)}, async ({ page }) => {
${input.control ? HOLD : ""}${lines}
});
`;
}
