import type { Category, RawErrorKind } from "./types";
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

function body(input: ReproInput): { name: string; lines: string } {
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
${OPEN}
  expect(seen.filter((text) => normalize(text) === BUG)).toEqual([]);`,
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
${OPEN}
  expect(failures).toEqual([]);`,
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
${lines}
});
`;
}
