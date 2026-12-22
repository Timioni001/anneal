import type { BrowserContext, Page } from "playwright";
import {
  type ControlOutcome,
  type ControlResult,
  type ControlTarget,
  type FoundControl,
  isRiskyLabel,
  isTracker,
  LIST_CONTROLS,
  WATCHER,
} from "../shared/press";
import { isThirdParty, pathOf, resourcePath } from "../shared/site";
import type { RawError } from "../shared/types";
import { isSameOrigin, looksStateChanging } from "../shared/urlSafety";

/** Waits until the page stops changing. Apps that load data over a socket never look "idle" to the browser. */
export async function settle(page: Page, maxMs = 5000): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await page
    .evaluate(
      `new Promise((done) => {
        const started = Date.now();
        let last = started;
        const observer = new MutationObserver(() => { last = Date.now(); });
        observer.observe(document, { subtree: true, childList: true, characterData: true });
        const timer = setInterval(() => {
          if (Date.now() - last < 600 && Date.now() - started < ${maxMs}) return;
          clearInterval(timer); observer.disconnect(); done();
        }, 100);
      })`,
    )
    .catch(() => {});
}

export async function listControls(page: Page): Promise<FoundControl[]> {
  const all = await page.evaluate(LIST_CONTROLS);
  return (all as FoundControl[]).map((control) =>
    control.skip || !isRiskyLabel(control.label) ? control : { ...control, skip: "It could delete, pay or sign out" },
  );
}

/** The same button in the same place on many pages is one button. */
export const signature = (control: FoundControl): string => [control.role, control.label, control.css].join("|");

/** What WATCHER leaves in the page. */
interface Watched {
  __anneal: { wired(el: Element): boolean };
}

export interface PressDeps {
  context: BrowserContext;
  origin: string;
  /** Counts writes that were stopped anywhere in the browser. */
  heldWrites: () => number;
  allowed: (url: string) => boolean;
  throttle: () => Promise<void>;
  /** The page threw while loading, so buttons without code may be its victims. */
  crashed: boolean;
  shoot: (page: Page) => Promise<string | undefined>;
}
export interface Pressed {
  result: ControlResult;
  errors: RawError[];
  screenshot?: string;
}
interface Attempt {
  effects: string[];
  errors: RawError[];
  held: boolean;
  wired: boolean;
  /** Which of the controls with this role and name it is. */
  nth?: number;
  /** Set when the control could not be pressed. */
  blocked?: string;
}

export class Presser {
  private page: Page | undefined;
  private dirty = true;

  constructor(
    private readonly deps: PressDeps,
    private readonly url: string,
  ) {}

  async open(): Promise<Page> {
    await this.close();
    await this.deps.throttle();
    const page = await this.deps.context.newPage();
    await page.addInitScript(WATCHER);
    await page.route("**/*", (route) => {
      const request = route.request();
      if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return route.fallback();
      const target = request.url();
      const leaves = !isSameOrigin(target, this.deps.origin);
      return leaves || looksStateChanging(target) || !this.deps.allowed(target)
        ? route.abort("blockedbyclient")
        : route.fallback();
    });
    this.page = page;
    await page.goto(this.url, { waitUntil: "load", timeout: 30_000 });
    await settle(page, 2000);
    this.dirty = false;
    return page;
  }

  async close(): Promise<void> {
    await this.page?.close().catch(() => {});
    this.page = undefined;
    this.dirty = true;
  }

  private async attempt(control: FoundControl, waitMs: number): Promise<Attempt> {
    const page = this.dirty || !this.page ? await this.open() : this.page;
    const seen: Attempt = { effects: [], errors: [], held: false, wired: true };
    const target = page.locator(`css=${control.css}`);
    const still = (await listControls(page)).find((c) => c.css === control.css && c.label === control.label);
    if (!still) return { ...seen, blocked: "It was gone when the page opened again" };

    const effect = (what: string) => () => void seen.effects.push(what);
    const add = (error: Omit<RawError, "pageUrl" | "path">) => {
      const file = error.exchange?.url;
      seen.errors.push({
        pageUrl: this.url,
        path: file ? resourcePath(file, this.deps.origin) : pathOf(this.url),
        ...error,
      });
    };
    const background = new Set<string>();
    let listening = false;
    const cleanups: (() => void)[] = [];
    const on = (name: string, handler: (value: never) => void) => {
      page.on(name as "request", handler as never);
      cleanups.push(() => page.off(name as "request", handler as never));
    };
    on("request", (request: { url(): string }) => {
      if (/^https?:/.test(request.url()) && isTracker(request.url())) return;
      const where = request.url().split("?")[0]!;
      if (!listening) background.add(where);
      else if (!background.has(where)) seen.effects.push("sent a request");
    });
    on("dialog", (dialog: { dismiss(): Promise<void> }) => {
      if (listening) seen.effects.push("asked a question");
      void dialog.dismiss().catch(() => {});
    });
    on("popup", (popup: Page) => {
      seen.effects.push("opened a window");
      void popup.close().catch(() => {});
    });
    on("download", effect("started a download"));
    on("filechooser", effect("asked for a file"));
    on("pageerror", (error: Error) => {
      if (!listening) return void background.add(error.message);
      // The browser says no to video, full screen and the like without a real person there.
      if (background.has(error.message) || /^(NotAllowed|Abort|NotSupported)Error$/.test(error.name)) return;
      const source = /\bhttps?:\/\/[^\s)]+/.exec(error.stack ?? "")?.[0];
      add({
        kind: "uncaught",
        category: "crash",
        message: `${error.name}: ${error.message}`,
        ...(error.stack ? { stack: error.stack } : {}),
        thirdParty: source ? isThirdParty(source, this.deps.origin) : false,
      });
    });
    on(
      "response",
      (response: { url(): string; status(): number; request(): { method(): string; resourceType(): string } }) => {
        const type = response.request().resourceType();
        const status = response.status();
        if (!listening || (type !== "fetch" && type !== "xhr") || status < 400 || [401, 407, 429].includes(status))
          return;
        if (background.has(response.url().split("?")[0]!)) return;
        const method = response.request().method();
        add({
          kind: "http_error",
          category: "api_error",
          message: `${method} ${response.url().split("?")[0]} answered ${status}`,
          exchange: { method, url: response.url(), status, resourceType: type },
          thirdParty: isThirdParty(response.url(), this.deps.origin),
        });
      },
    );

    try {
      const before = page.url();
      try {
        // Hover styles and menus come first, so they do not count as an answer to the press.
        await target.hover({ timeout: 2500 });
      } catch {
        return { ...seen, blocked: "Something covers it" };
      }
      await page.waitForTimeout(400);
      seen.wired = await target.evaluate((el) => (window as unknown as Watched).__anneal.wired(el));
      const nth = await this.position(page, control);
      if (nth >= 0) seen.nth = nth;
      await page.evaluate("window.__anneal.listen()");
      const held = this.deps.heldWrites();
      listening = true;
      try {
        await target.click({ timeout: 2500, noWaitAfter: true });
      } catch {
        return { ...seen, blocked: "Something covers it" };
      }
      const until = Date.now() + waitMs;
      while (Date.now() < until) {
        await page.waitForTimeout(100);
        const inside = (await page.evaluate("window.__anneal.effects()").catch(() => ["opened a page"])) as string[];
        if (inside.length || seen.effects.length || seen.errors.length || this.deps.heldWrites() > held) {
          seen.effects.push(...inside);
          // An error often follows the first visible change.
          await page.waitForTimeout(500);
          break;
        }
      }
      // "#" is where a placeholder link goes. That is the same as going nowhere.
      if (page.url().replace(/#$/, "") !== before.replace(/#$/, "")) seen.effects.push("opened a page");
      seen.held = this.deps.heldWrites() > held;
      // Whatever goes wrong after Anneal stopped a request is Anneal's doing.
      if (seen.held) seen.errors = [];
      return seen;
    } finally {
      for (const cleanup of cleanups) cleanup();
      this.dirty = seen.effects.length > 0 || seen.errors.length > 0 || seen.held || page.isClosed();
      if (!this.dirty) await page.evaluate("window.__anneal.settle()").catch(() => (this.dirty = true));
    }
  }

  async press(control: FoundControl): Promise<Pressed> {
    const target: ControlTarget = {
      label: control.label,
      css: control.css,
      ...(control.role ? { role: control.role } : {}),
    };
    const say = (outcome: ControlOutcome, note?: string): ControlResult => ({
      ...target,
      pageUrl: this.url,
      outcome,
      ...(note ? { note } : {}),
    });
    const first = await this.attempt(control, 1500);
    if (first.blocked) return { result: say("skipped", first.blocked), errors: [] };
    const suspicious = first.errors.length > 0 || (first.effects.length === 0 && !first.held && !first.wired);
    if (!suspicious) {
      if (first.held) return { result: say("held", "It tries to save or send something"), errors: [] };
      const what = first.effects[0];
      return what
        ? { result: say("works", `It ${what}`), errors: [] }
        : { result: say("quiet", "Code is attached, but nothing visible happened"), errors: [] };
    }

    // Nothing is reported on one look. The same thing has to happen again on a fresh page.
    this.dirty = true;
    const again = await this.attempt(control, 3000);
    if (again.blocked) return { result: say("skipped", again.blocked), errors: [] };
    if (again.nth !== undefined) target.nth = again.nth;
    const known = new Set(first.errors.map((error) => error.message));
    const errors = again.errors
      .filter((error) => known.has(error.message))
      .map((error) => ({ ...error, control: target }));
    const page = this.page!;
    const shot = async () => {
      await page
        .locator(`css=${control.css}`)
        .evaluate(
          (el) => {
            (el as HTMLElement).style.outline = "4px solid #ff6a13";
            (el as HTMLElement).style.outlineOffset = "4px";
          },
          undefined,
          { timeout: 1000 },
        )
        .catch(() => {});
      this.dirty = true;
      return this.deps.shoot(page);
    };
    if (errors.length > 0) {
      const screenshot = await shot();
      return {
        result: say("breaks", errors[0]!.message.split("\n")[0]!.slice(0, 200)),
        errors,
        ...(screenshot ? { screenshot } : {}),
      };
    }
    if (first.effects.length > 0 || again.effects.length > 0 || again.held || again.errors.length > 0) {
      return { result: say("works", again.effects[0] ? `It ${again.effects[0]}` : undefined), errors: [] };
    }
    if (this.deps.crashed)
      return { result: say("quiet", "The page crashed while loading, which may be why nothing happens"), errors: [] };
    if (again.wired) return { result: say("quiet", "Code is attached, but nothing visible happened"), errors: [] };
    const screenshot = await shot();
    return {
      result: say("dead", "Nothing happens, and no code is attached to it"),
      errors: [
        {
          kind: "dead_control",
          category: "dead_button",
          pageUrl: this.url,
          path: pathOf(this.url),
          message: `"${control.label}" does nothing when pressed`,
          thirdParty: false,
          control: target,
        },
      ],
      ...(screenshot ? { screenshot } : {}),
    };
  }

  /** A role and a name survive a redesign better than a CSS path, so the test uses them when they work. */
  private async position(page: Page, control: FoundControl): Promise<number> {
    if (!control.named || !control.role) return -1;
    const same = page.getByRole(control.role as "button", { name: control.label, exact: true });
    const wanted = await page
      .locator(`css=${control.css}`)
      .elementHandle({ timeout: 1000 })
      .catch(() => null);
    if (!wanted) return -1;
    return same.evaluateAll((all, el) => all.indexOf(el as HTMLElement), wanted).catch(() => -1);
  }
}
