import type { BrowserContext, Page, Response } from "playwright";
import { FOREIGN_ORIGIN } from "../shared/grouping";
import {
  describePrivateFile,
  findPrivateData,
  findSecrets,
  isAdminPath,
  PRIVATE_FILES,
  readableSessionCookie,
  TURNED_AWAY,
} from "../shared/security";
import { isThirdParty, pathOf, resourcePath } from "../shared/site";
import type { RawError, SecurityDetail, SecurityKind } from "../shared/types";
import { isSameOrigin } from "../shared/urlSafety";
import { settle } from "./press";

const MAX_BODY = 8_000_000;

interface SecurityHost {
  origin: string;
  maxCorsChecks: number;
  emit(error: RawError): void;
  allowed(url: string): boolean;
  throttle(): Promise<void>;
  timeLeft(): number;
}

/**
 * Runs only on sites whose owner is verified. It reads what the pages already receive, and asks for a
 * handful of addresses with plain GETs. It guesses no password, sends no payload and keeps no secret.
 */
export class SecurityCheck {
  private readonly reported = new Set<string>();
  private readonly read = new Set<string>();
  private readonly answers = new Map<string, string>();
  private home = "";

  constructor(private readonly host: SecurityHost) {}

  private report(
    kind: SecurityKind,
    pageUrl: string,
    url: string,
    message: string,
    security: SecurityDetail = {},
    status?: number,
  ): void {
    const key = `${kind} ${message}`;
    if (this.reported.has(key)) return;
    this.reported.add(key);
    this.host.emit({
      kind,
      category: "security",
      pageUrl,
      path: resourcePath(url, this.host.origin),
      message,
      exchange: { method: "GET", url, ...(status !== undefined ? { status } : {}) },
      security,
      thirdParty: false,
    });
  }

  /** Call before the page is opened, and wait for the result before it is closed. */
  watch(page: Page, pageUrl: string): () => Promise<void> {
    this.home ||= pageUrl;
    const pending: Promise<void>[] = [];
    page.on("response", (response) => void pending.push(this.inspect(response, pageUrl).catch(() => {})));
    return async () => {
      await Promise.race([Promise.all(pending), new Promise((done) => setTimeout(done, 5_000))]);
    };
  }

  private async inspect(response: Response, pageUrl: string): Promise<void> {
    const request = response.request();
    const url = response.url();
    const type = request.resourceType();
    const own = !isThirdParty(url, this.host.origin);
    if (own) {
      for (const { name, value } of await response.headersArray()) {
        if (name.toLowerCase() !== "set-cookie") continue;
        for (const line of value.split("\n")) {
          const cookie = readableSessionCookie(line);
          if (cookie)
            this.report(
              "readable_cookie",
              pageUrl,
              url,
              `Any script on the page can read the sign-in cookie ${cookie}`,
              {
                cookie,
              },
            );
        }
      }
    }
    const api = type === "xhr" || type === "fetch";
    if (!response.ok() || !(api || (own && (type === "script" || type === "document")))) return;
    // The same script comes with every page.
    if (type === "script" && this.read.has(url)) return;
    this.read.add(url);
    const text = await response.text();
    if (text.length > MAX_BODY) return;
    for (const secret of findSecrets(text)) {
      this.report(
        "leaked_secret",
        pageUrl,
        url,
        `${pathOf(url).split("?")[0]} sends every visitor a ${secret.name} (${secret.masked})`,
        { pattern: secret.pattern, ...(secret.serviceRole ? { serviceRole: true } : {}) },
      );
    }
    if (!api || !/^\s*[[{]/.test(text)) return;
    if (request.method() === "GET" && isSameOrigin(url, this.host.origin)) this.answers.set(url.split("?")[0]!, url);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return;
    }
    const data = findPrivateData(body);
    if (!data) return;
    const who = data.records === 1 ? "one person's" : `${data.records} people's`;
    this.report(
      "exposed_data",
      pageUrl,
      url,
      `${resourcePath(url, this.host.origin).split("?")[0]} sends ${who} ${data.fields.join(", ")} to visitors who are not signed in`,
      { fields: data.fields, credentials: data.credentials },
      response.status(),
    );
  }

  /** The few requests of its own. Returns whether everything was asked. */
  async ask(context: BrowserContext, opened: readonly string[]): Promise<boolean> {
    if (!this.home) return false;
    const get = async (url: string, headers: Record<string, string> = {}) => {
      if (!this.host.allowed(url)) return null;
      await this.host.throttle();
      return await context.request.get(url, { headers, timeout: 15_000, maxRedirects: 0 }).catch(() => null);
    };
    for (const path of PRIVATE_FILES) {
      if (this.host.timeLeft() < 20_000) return false;
      const url = this.host.origin + path;
      const response = await get(url);
      const holds = response?.ok() ? describePrivateFile(path, await response.text().catch(() => "")) : null;
      if (holds) this.report("exposed_file", this.home, url, `Anyone can open ${path}. It holds ${holds}`, {}, 200);
      await response?.dispose();
    }
    for (const url of [...this.answers.values()].slice(0, this.host.maxCorsChecks)) {
      if (this.host.timeLeft() < 20_000) return false;
      const response = await get(url, { origin: FOREIGN_ORIGIN });
      const headers = response?.headers() ?? {};
      if (
        headers["access-control-allow-origin"] === FOREIGN_ORIGIN &&
        headers["access-control-allow-credentials"] === "true"
      )
        this.report(
          "open_cors",
          this.home,
          url,
          `Any website can read ${pathOf(url).split("?")[0]} as the visitor who is signed in`,
        );
      await response?.dispose();
    }
    const admin = new Set(opened.filter((url) => isAdminPath(new URL(url).pathname)));
    admin.add(`${this.host.origin}/admin`);
    for (const url of [...admin].slice(0, 3)) {
      if (this.host.timeLeft() < 40_000) return false;
      if (!this.host.allowed(url)) continue;
      const seen = await this.look(context, url);
      if (!seen) continue;
      // An app that shows the same thing at an address that cannot exist has no admin page here.
      const nowhere = await this.look(context, `${this.host.origin}/admin-anneal-check-404`);
      if (nowhere?.text === seen.text) continue;
      const pageUrl = opened.includes(url) ? url : this.home;
      this.report("open_admin", pageUrl, url, `${pathOf(url)} opens without signing in`, {}, 200);
    }
    return true;
  }

  /** What a page shows, or null when it is missing, empty or asks who you are. */
  private async look(context: BrowserContext, url: string): Promise<{ text: string } | null> {
    await this.host.throttle();
    const page = await context.newPage();
    try {
      const response = await page.goto(url, { waitUntil: "load", timeout: 20_000 });
      await settle(page);
      if (
        !response?.ok() ||
        new URL(page.url()).pathname.replace(/\/$/, "") !== new URL(url).pathname.replace(/\/$/, "")
      )
        return null;
      const text = (await page.locator("body").innerText()).trim();
      const controls = await page.locator("table, input, button, select").count();
      return text.length < 20 || controls === 0 || TURNED_AWAY.test(text) ? null : { text };
    } catch {
      return null;
    } finally {
      await page.close().catch(() => {});
    }
  }
}
