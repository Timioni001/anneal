/**
 * Runs inside a Daytona sandbox: node probe.mjs config.json
 * Opens each page in headless Chromium and appends one JSON line per page to
 * results.jsonl, so the caller can stream progress while the probe is running.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { isAllowedByRobots } from "../shared/robots";
import { isThirdParty, pathOf, resourcePath } from "../shared/site";
import type { PageResult, RawError } from "../shared/types";
import { isSameOrigin, looksStateChanging, normalizePageUrl } from "../shared/urlSafety";
import type { ProbeConfig } from "./config";
import { startEgressProxy, type EgressProxy } from "./egressProxy";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ASSETS = new Set(["image", "stylesheet", "script", "font", "media"]);
/** Answers that mean "robots not welcome" or "sign in", not "this page is broken". */
const WALL = new Set([401, 403, 407, 429]);
/** What page code reports when Watch mode stops one of its writes. */
const BLOCKED_WRITE_NOISE = /failed to fetch|network ?error|load failed|err_blocked_by_client|status code 0/i;

const config = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as ProbeConfig;
const started = Date.now();
const outFile = join(config.outDir, "results.jsonl");
const emit = (value: unknown): void => appendFileSync(outFile, `${JSON.stringify(value)}\n`);
const timeLeft = (): number => config.maxMs - (Date.now() - started);

let lastVisit = 0;
async function throttle(): Promise<void> {
  const wait = lastVisit + config.intervalMs - Date.now();
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  lastVisit = Date.now();
}

function stackHost(stack: string | undefined): string | undefined {
  return /\bhttps?:\/\/[^\s)]+/.exec(stack ?? "")?.[0];
}

async function visit(
  context: BrowserContext,
  proxy: EgressProxy,
  url: string,
  index: number,
): Promise<{ result: PageResult; links: string[] }> {
  const page = await context.newPage();
  const path = pathOf(url);
  const errors: RawError[] = [];
  const consoleLines: string[] = [];
  const badUrls = new Set<string>();
  let blockedWrites = 0;
  const thirdParty = (target: string | undefined): boolean => (target ? isThirdParty(target, config.origin) : false);
  const add = (error: Omit<RawError, "pageUrl" | "path">): void => {
    if (errors.length >= config.maxErrorsPerPage) return;
    // A broken file belongs to its own address, so one bad logo on 40 pages is one finding.
    const resource = error.exchange && error.exchange.resourceType !== "document" ? error.exchange.url : undefined;
    errors.push({ pageUrl: url, path: resource ? resourcePath(resource, config.origin) : path, ...error });
  };
  const refused = (target: string): boolean => proxy.refused.has(new URL(target).hostname);

  await page.route("**/*", async (route) => {
    const request = route.request();
    if (config.readOnly && !READ_METHODS.has(request.method())) {
      blockedWrites++;
      return route.abort("blockedbyclient");
    }
    return route.fallback();
  });

  page.on("pageerror", (error) => {
    add({
      kind: "uncaught",
      category: "crash",
      message: `${error.name}: ${error.message}`,
      stack: error.stack,
      thirdParty: thirdParty(stackHost(error.stack)),
    });
  });
  page.on("console", (line) => {
    const text = line.text().slice(0, 1000);
    if (consoleLines.length < 50 && ["error", "warning"].includes(line.type())) {
      consoleLines.push(`${line.type()}: ${text}`);
    }
    const insecure = /^Mixed Content: .*? insecure [^']*'(http:[^']+)'/.exec(text)?.[1];
    if (insecure) {
      if (badUrls.has(insecure)) return;
      badUrls.add(insecure);
      add({
        kind: "mixed_content",
        category: "mixed_content",
        message: `Loads ${insecure} over plain http`,
        exchange: { method: "GET", url: insecure },
        thirdParty: false,
      });
      return;
    }
    if (line.type() !== "error") return;
    // The network listeners below already record these with more detail.
    if (/^Failed to load resource|^Access to (fetch|XMLHttpRequest|script|font)/.test(text)) return;
    add({
      kind: "console",
      category: "crash",
      message: text,
      thirdParty: thirdParty(line.location().url || undefined),
    });
  });
  page.on("response", (response) => {
    const request = response.request();
    const status = response.status();
    const target = response.url();
    if (status < 400 || request.isNavigationRequest() || refused(target)) return;
    const type = request.resourceType();
    const isApi = type === "xhr" || type === "fetch";
    if (isApi ? WALL.has(status) && status !== 403 : !ASSETS.has(type)) return;
    if (badUrls.has(target)) return;
    badUrls.add(target);
    add({
      kind: isApi ? "http_error" : "broken_asset",
      category: isApi ? "api_error" : "broken_asset",
      message: `${request.method()} ${target.split("?")[0]} answered ${status}`,
      exchange: { method: request.method(), url: target, status, resourceType: type },
      thirdParty: thirdParty(target),
    });
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "failed";
    const target = request.url();
    if (/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT/.test(failure) || request.isNavigationRequest()) return;
    if (!/^https?:/.test(target) || refused(target) || badUrls.has(target)) return;
    badUrls.add(target);
    const type = request.resourceType();
    const asset = ASSETS.has(type);
    add({
      kind: asset ? "broken_asset" : "request_failed",
      category: asset ? "broken_asset" : "network",
      message: `${request.method()} ${target.split("?")[0]} failed: ${failure}`,
      exchange: { method: request.method(), url: target, resourceType: type, failure },
      thirdParty: thirdParty(target),
    });
  });

  const result: PageResult = {
    url,
    finalUrl: url,
    path,
    outcome: "ok",
    blockedWrites: 0,
    consoleLines,
    errors,
  };
  let links: string[] = [];
  try {
    const response = await page.goto(url, {
      waitUntil: "load",
      timeout: Math.max(1000, Math.min(30_000, timeLeft())),
    });
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    result.finalUrl = page.url();
    result.title = (await page.title()).slice(0, 300);
    const status = response?.status();
    if (status !== undefined) result.status = status;
    if (!isSameOrigin(result.finalUrl, config.origin)) {
      return { result: skipped(result, "It redirects to another site"), links };
    }
    if (status !== undefined && WALL.has(status)) {
      return { result: skipped(result, `The site answered ${status} to our browser`), links };
    }
    if (status !== undefined && status >= 400) {
      // An error page's own noise is a symptom. Report the status once.
      errors.length = 0;
      add({
        kind: "document_error",
        category: "broken_link",
        message: `The page answered ${status}`,
        exchange: { method: "GET", url, status, resourceType: "document" },
        thirdParty: false,
      });
    } else {
      await inspect(page, add, badUrls, result);
      links = await page
        .locator("a[href]")
        .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href).slice(0, 500));
    }
  } catch (error) {
    const message = (error as Error).message.split("\n")[0]!;
    const code = /net::(ERR_[A-Z_]+)/.exec(message)?.[1];
    if (refused(url)) return { result: skipped(result, "It points to a private network"), links };
    if (code === "ERR_ABORTED") return { result: skipped(result, "It is a download"), links };
    errors.length = 0;
    add({
      kind: "document_error",
      category: code ? "network" : "slow",
      message: code ? `The page did not load: ${code}` : "The page did not finish loading in 30 seconds",
      exchange: { method: "GET", url, resourceType: "document", failure: code ?? "timeout" },
      thirdParty: false,
    });
  } finally {
    if (blockedWrites > 0) {
      const kept = errors.filter((e) => !BLOCKED_WRITE_NOISE.test(e.message));
      errors.splice(0, errors.length, ...kept);
    }
    result.blockedWrites = blockedWrites;
    if (result.outcome !== "skipped" && errors.length > 0) {
      result.outcome = "problem";
      const file = `${index}.jpg`;
      const shot = await page
        .screenshot({ path: join(config.outDir, file), type: "jpeg", quality: 72, timeout: 10_000 })
        .catch(() => null);
      if (shot) result.screenshot = file;
    }
    await page.close().catch(() => {});
  }
  return { result, links };
}

function skipped(result: PageResult, reason: string): PageResult {
  result.outcome = "skipped";
  result.skipReason = reason;
  result.errors.length = 0;
  return result;
}

async function inspect(
  page: Page,
  add: (error: Omit<RawError, "pageUrl" | "path">) => void,
  badUrls: Set<string>,
  result: PageResult,
): Promise<void> {
  const seen = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const images = [...document.images]
      .filter((img) => img.complete && img.currentSrc && img.naturalWidth === 0)
      .map((img) => img.currentSrc);
    const insecure =
      location.protocol === "https:"
        ? [
            ...document.querySelectorAll(
              "img[src^='http:'],script[src^='http:'],iframe[src^='http:'],link[rel='stylesheet'][href^='http:']",
            ),
          ].map((el) => el.getAttribute("src") ?? el.getAttribute("href") ?? "")
        : [];
    return { loadMs: Math.round(nav?.loadEventEnd ?? 0), images, insecure };
  });
  if (seen.loadMs > 0) result.loadMs = seen.loadMs;
  for (const src of new Set(seen.images)) {
    // An SVG with no intrinsic size also reports a width of 0.
    if (!/^https?:/.test(src) || /\.svg([?#]|$)/i.test(src) || badUrls.has(src)) continue;
    badUrls.add(src);
    add({
      kind: "broken_asset",
      category: "broken_asset",
      message: `The image ${src.split("?")[0]} does not display`,
      exchange: { method: "GET", url: src, resourceType: "image" },
      thirdParty: isThirdParty(src, config.origin),
    });
  }
  for (const src of new Set(seen.insecure)) {
    if (!src || badUrls.has(src)) continue;
    badUrls.add(src);
    add({
      kind: "mixed_content",
      category: "mixed_content",
      message: `Loads ${src} over plain http`,
      exchange: { method: "GET", url: src },
      thirdParty: false,
    });
  }
  if (seen.loadMs > config.slowPageMs) {
    add({
      kind: "slow",
      category: "slow",
      message: "The page takes too long to load",
      thirdParty: false,
    });
  }
}

/** Pages Firecrawl did not list can still be linked. One GET each finds the dead ones. */
async function checkLinks(context: BrowserContext, linkedFrom: Map<string, string>): Promise<number> {
  let checked = 0;
  for (const [target, source] of linkedFrom) {
    if (checked >= config.maxLinkChecks || timeLeft() < 15_000) break;
    if (!isAllowedByRobots(config.robots, target) || looksStateChanging(target)) continue;
    await throttle();
    checked++;
    const response = await context.request.get(target, { timeout: 15_000, maxRedirects: 5 }).catch(() => null);
    const status = response?.status();
    await response?.dispose();
    if (status === undefined || status < 400 || WALL.has(status)) continue;
    emit({
      type: "link",
      error: {
        kind: "broken_link",
        category: "broken_link",
        pageUrl: source,
        path: pathOf(target),
        message: `The link answered ${status}`,
        exchange: { method: "GET", url: target, status, resourceType: "document" },
        thirdParty: false,
      } satisfies RawError,
    });
  }
  return checked;
}

async function main(): Promise<void> {
  mkdirSync(config.outDir, { recursive: true });
  writeFileSync(outFile, "");
  const proxy = await startEgressProxy(config.allowHosts);
  const browser = await chromium.launch({
    proxy: { server: proxy.url, bypass: "<-loopback>" },
    args: ["--disable-dev-shm-usage", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: "block",
      acceptDownloads: false,
      userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36 AnnealBot/1.0`,
    });
    // Live sockets can change state too. Watch mode lets the page think it connected.
    if (config.readOnly) await context.routeWebSocket(/.*/, () => {});
    const visited = new Set(config.urls);
    const linkedFrom = new Map<string, string>();
    for (const [index, url] of config.urls.entries()) {
      if (timeLeft() < 5_000) {
        const result: PageResult = {
          url,
          finalUrl: url,
          path: pathOf(url),
          outcome: "ok",
          blockedWrites: 0,
          consoleLines: [],
          errors: [],
        };
        emit({ type: "page", result: skipped(result, "Time ran out") });
        continue;
      }
      await throttle();
      const { result, links } = await visit(context, proxy, url, index);
      emit({ type: "page", result });
      for (const link of links) {
        const clean = normalizePageUrl(link);
        if (!clean || !isSameOrigin(clean, config.origin) || visited.has(clean)) continue;
        if (!linkedFrom.has(clean)) linkedFrom.set(clean, url);
      }
    }
    const linksChecked = await checkLinks(context, linkedFrom);
    emit({ type: "done", linksChecked, refusedHosts: [...proxy.refused] });
  } finally {
    await browser.close();
    proxy.close();
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    emit({ type: "fatal", message: (error as Error).message.split("\n")[0] });
    process.exit(1);
  },
);
