/**
 * Judges one running version of an app: node judge.mjs <config.json>
 * Looks at what it does, then how fast it loads on a slow phone.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { Frame, PageBehaviour, PageReport, SeenImage, Speed } from "../shared/evolve";
import { isConvexHttpRead, isConvexRead, isConvexSocket, type ControlOutcome } from "../shared/press";
import { listControls, Presser, settle } from "./press";

export interface JudgeConfig {
  baseUrl: string;
  /** Pages to judge. Empty on the first look, which finds them. */
  paths: string[];
  maxPages: number;
  /** Buttons pressed on each page. */
  maxControls: number;
  samples: number;
  behaviour: boolean;
  film: boolean;
  /** Pictures of the original on this machine. The first look fills it. */
  shots: string;
  out: string;
}
export interface JudgeOutput {
  pages: PageReport[];
  film: Frame[];
}

const config = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as JudgeConfig;
const origin = new URL(config.baseUrl).origin;
const VIEW = { width: 412, height: 823 };
/** About a mid-range phone on slow 4G. The same handicap for every version. */
const NETWORK = { offline: false, latency: 150, downloadThroughput: 204_800, uploadThroughput: 96_000 };
const CPU = 4;

const TIMING = `(() => {
  const t = (window.__speed = { fcp: 0, lcp: 0, blocked: 0, hero: "" });
  const on = (type, handle) => { try { new PerformanceObserver((l) => l.getEntries().forEach(handle)).observe({ type, buffered: true }); } catch {} };
  on("paint", (e) => { if (e.name === "first-contentful-paint") t.fcp = e.startTime; });
  on("largest-contentful-paint", (e) => { t.lcp = e.startTime; t.hero = e.url || ""; });
  on("longtask", (e) => { t.blocked += Math.max(0, e.duration - 50); });
})();`;
interface Timing {
  fcp: number;
  lcp: number;
  blocked: number;
  hero: string;
}

const isWrite = (method: string, url: string) =>
  !["GET", "HEAD", "OPTIONS"].includes(method) && !isConvexHttpRead(method, url);

/** A phone nobody has used yet: no cache, no cookies. */
const phone = (browser: Browser): Promise<BrowserContext> =>
  browser.newContext({
    viewport: VIEW,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    acceptDownloads: false,
  });

async function time(
  browser: Browser,
  path: string,
  film: boolean,
): Promise<{ speed: Speed; hero: string; heaviest: PageReport["heaviest"]; frames: Frame[] }> {
  const context = await phone(browser);
  try {
    const page = await context.newPage();
    await page.addInitScript(TIMING);
    const cdp = await context.newCDPSession(page);
    const files = new Map<string, { url: string; type: string; bytes: number }>();
    cdp.on("Network.responseReceived", (e) => files.set(e.requestId, { url: e.response.url, type: e.type, bytes: 0 }));
    cdp.on("Network.loadingFinished", (e) => {
      const file = files.get(e.requestId);
      if (file) file.bytes = e.encodedDataLength;
    });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", NETWORK);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
    const frames: Frame[] = [];
    let began = 0;
    if (film) {
      cdp.on("Page.screencastFrame", (e) => {
        void cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
        if (began) frames.push({ at: Math.max(0, Date.now() - began), jpeg: e.data });
      });
      await cdp.send("Page.startScreencast", { format: "jpeg", quality: 45, maxWidth: 260, maxHeight: 520 });
    }
    began = Date.now();
    await page.goto(config.baseUrl + path, { waitUntil: "load", timeout: 45_000 });
    await settle(page, 1500);
    const seen = (await page.evaluate("window.__speed")) as Timing;
    const all = [...files.values()];
    return {
      speed: {
        fcp: Math.round(seen.fcp),
        lcp: Math.round(seen.lcp || seen.fcp),
        blocked: Math.round(seen.blocked),
        bytes: all.reduce((sum, file) => sum + file.bytes, 0),
      },
      hero: seen.hero,
      heaviest: all
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 12)
        .map((file) => ({ ...file, url: file.url.replace(origin, "").slice(0, 200) })),
      frames,
    };
  } finally {
    await context.close();
  }
}

/** Compares two pictures in blocks, so noise in single pixels does not count. */
const DIFFER = `async ([a, b]) => {
  const load = async (data) => createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
  const [one, two] = await Promise.all([load(a), load(b)]);
  const width = Math.max(one.width, two.width), height = Math.max(one.height, two.height);
  const read = (image) => {
    const canvas = new OffscreenCanvas(Math.ceil(width / 12), Math.ceil(height / 12));
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.fillStyle = "#f0f"; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, image.width / 12, image.height / 12);
    return pen.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const x = read(one), y = read(two);
  let off = 0;
  for (let i = 0; i < x.length; i += 4)
    if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 48) off++;
  return off / (x.length / 4);
}`;

async function picture(page: Page): Promise<Buffer> {
  // Lazy images load only once they come near.
  await page.evaluate(`(async () => {
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 6000); y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    scrollTo(0, 0);
    await Promise.race([
      Promise.all([...document.images].map((i) => i.complete || new Promise((r) => { i.onload = i.onerror = r; }))),
      new Promise((r) => setTimeout(r, 5000)),
    ]);
    await document.fonts.ready;
  })()`);
  const height = Math.min(6000, (await page.evaluate("document.documentElement.scrollHeight")) as number);
  return await page.screenshot({
    animations: "disabled",
    caret: "hide",
    fullPage: true,
    clip: { x: 0, y: 0, width: VIEW.width, height },
    type: "png",
  });
}

async function look(
  browser: Browser,
  path: string,
): Promise<{ behaviour: PageBehaviour; images: Omit<SeenImage, "hero">[]; next: string[] }> {
  const context = await phone(browser);
  let held = 0;
  // The copy's own server gets no writes either, so every version starts from the same data.
  await context.route("**/*", (route) => {
    if (!isWrite(route.request().method(), route.request().url())) return route.fallback();
    held++;
    return route.abort("blockedbyclient");
  });
  await context.routeWebSocket(/.*/, (socket) => {
    if (!isConvexSocket(socket.url())) return void socket.onMessage(() => void held++);
    const server = socket.connectToServer();
    socket.onMessage((message) => (isConvexRead(message) ? server.send(message) : held++));
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("response", (response) => {
      if (response.status() >= 400 && response.url().startsWith(origin))
        errors.push(`${response.url().replace(origin, "").split("?")[0]} answered ${response.status()}`);
    });
    const response = await page.goto(config.baseUrl + path, { waitUntil: "load", timeout: 45_000 });
    await settle(page, 3000);
    const seen = (await page.evaluate(`(() => {
      const text = (s) => s.replace(/\\s+/g, " ").trim();
      return {
        title: document.title,
        lines: [...new Set(document.body.innerText.split("\\n").map(text).filter(Boolean))].slice(0, 400),
        links: [...new Set([...document.links].map((a) => a.href.replace(location.origin, "").split("#")[0]).filter(Boolean))].slice(0, 200),
        images: [...document.images].map((i) => { const b = i.getBoundingClientRect(); return { src: i.currentSrc || i.src, shownWidth: Math.round(b.width), aboveFold: b.top < innerHeight && b.bottom > 0 }; }),
      };
    })()`)) as { title: string; lines: string[]; links: string[]; images: Omit<SeenImage, "hero">[] };

    const file = join(config.shots, `${encodeURIComponent(path)}.png`);
    const shot = await picture(page);
    let visual = 0;
    if (existsSync(file)) {
      const blank = await context.newPage();
      visual = (await blank.evaluate(
        `(${DIFFER})(${JSON.stringify([readFileSync(file).toString("base64"), shot.toString("base64")])})`,
      )) as number;
      await blank.close();
    } else writeFileSync(file, shot);

    const controls: Record<string, ControlOutcome> = {};
    const found = (await listControls(page)).filter((control) => !control.skip).slice(0, config.maxControls);
    if (found.length > 0) {
      const presser = new Presser(
        {
          context,
          origin,
          heldWrites: () => held,
          allowed: () => true,
          throttle: async () => {},
          crashed: errors.length > 0,
          shoot: async () => undefined,
        },
        config.baseUrl + path,
      );
      try {
        for (const control of found) {
          let name = control.label;
          for (let i = 2; name in controls; i++) name = `${control.label} (${i})`;
          controls[name] = (await presser.press(control)).result.outcome;
        }
      } finally {
        await presser.close();
      }
    }
    return {
      behaviour: {
        path,
        status: response?.status() ?? 0,
        title: seen.title,
        lines: seen.lines,
        links: seen.links,
        controls,
        errors: [...new Set(errors)].slice(0, 20),
        visual,
      },
      images: seen.images.map((image) => ({ ...image, src: image.src.replace(origin, "") })),
      next: seen.links.filter((href) => href.startsWith("/") && !href.startsWith("//") && !/\.\w{2,4}$/.test(href)),
    };
  } finally {
    await context.close();
  }
}

const nothing = (path: string): PageBehaviour => ({
  path,
  status: 200,
  title: "",
  lines: [],
  links: [],
  controls: {},
  errors: [],
  visual: 0,
});

mkdirSync(config.shots, { recursive: true });
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
try {
  const find = config.paths.length === 0;
  const film: Frame[] = [];
  const seen = new Map<string, Awaited<ReturnType<typeof look>>>();
  const lookAt = (paths: readonly string[]) =>
    Promise.all(paths.map(async (path) => void seen.set(path, await look(browser, path))));
  let paths = find ? ["/"] : config.paths;
  if (config.behaviour) await lookAt(paths);
  if (find) {
    const found = seen.get("/")!.next.map((link) => link.split("?")[0]!);
    const others = [...new Set(found)].filter((path) => path !== "/").slice(0, config.maxPages - 1);
    await lookAt(others);
    // A page that is broken to begin with teaches nothing about speed.
    paths = ["/", ...others.filter((path) => seen.get(path)!.behaviour.status < 400)];
  }
  // One page at a time from here on, so nothing else slows down what is being measured.
  const pages: PageReport[] = [];
  for (const [i, path] of paths.entries()) {
    const samples: Speed[] = [];
    let hero = "";
    let heaviest: PageReport["heaviest"] = [];
    for (let n = 0; n < config.samples; n++) {
      const timed = await time(browser, path, config.film && i === 0 && n === 0);
      // Filming takes work of its own, so that load is not counted.
      if (timed.frames.length > 0) {
        film.push(...timed.frames);
        samples.push((await time(browser, path, false)).speed);
      } else samples.push(timed.speed);
      hero = timed.hero.replace(origin, "");
      heaviest = timed.heaviest;
    }
    const looked = seen.get(path);
    pages.push({
      path,
      behaviour: looked?.behaviour ?? nothing(path),
      samples,
      images: (looked?.images ?? []).map((image) => ({ ...image, hero: image.src === hero })),
      heaviest,
    });
  }
  // Enough frames to show the race, few enough to store.
  const step = Math.max(1, film.length / 24);
  const kept =
    film.length <= 24
      ? film
      : Array.from({ length: 24 }, (_, n) => film[Math.min(film.length - 1, Math.round(n * step))]!);
  if (film.length > 0) kept[kept.length - 1] = film[film.length - 1]!;
  writeFileSync(config.out, JSON.stringify({ pages, film: kept } satisfies JudgeOutput));
} finally {
  await browser.close();
}
