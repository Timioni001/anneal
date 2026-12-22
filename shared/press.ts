/** How Anneal presses a page's controls. The rules live here; probe/press.ts does the pressing. */

export const CONTROL_OUTCOMES = ["works", "held", "breaks", "dead", "quiet", "skipped", "listed"] as const;
/**
 * works: something happened. held: it tried to save or send, and Anneal stopped it.
 * breaks: it threw an error or a request failed. dead: nothing happened and no code is attached.
 * quiet: code is attached, but nothing visible happened. skipped: not safe or not possible to press.
 * listed: found, not pressed, because nobody proved they own the site.
 */
export type ControlOutcome = (typeof CONTROL_OUTCOMES)[number];

export interface ControlTarget {
  label: string;
  /** Set when a role and a name find it. Tests prefer this over the CSS path. */
  role?: string;
  nth?: number;
  css: string;
}

export interface ControlResult extends ControlTarget {
  pageUrl: string;
  outcome: ControlOutcome;
  note?: string;
}

const RISKY =
  /\b(delete|remove|erase|destroy|wipe|reset|pay|buy|purchase|checkout|place order|order now|donate|subscribe|unsubscribe|deactivate|log ?out|sign ?out|cancel (my )?(plan|subscription|account|order))\b/i;

/** Every write is held back anyway. This is for the ones a site might do with a GET. */
export const isRiskyLabel = (label: string): boolean => RISKY.test(label);

/** Analytics answer every click. They say nothing about whether the button works. */
const TRACKERS =
  /(^|\.)(google-analytics|googletagmanager|doubleclick|facebook|posthog|segment|mixpanel|amplitude|hotjar|clarity|plausible|sentry|datadoghq|browser-intake-datadoghq|fullstory|heapanalytics|logrocket|cloudflareinsights|vercel-insights|usefathom|umami)\.(com|net|io|ms|is|dev)$/;
export function isTracker(url: string): boolean {
  const { hostname, pathname } = new URL(url);
  return TRACKERS.test(hostname) || /^\/(_vercel\/(insights|speed-insights)|ingest\/|cdn-cgi\/rum)/.test(pathname);
}

/** Convex apps read their data over a socket. Reads go through, and nothing else does. */
export const isConvexSocket = (url: string): boolean => /\/api\/\d[\w.-]*\/sync$/.test(new URL(url).pathname);

const CONVEX_READS = new Set(["Connect", "ModifyQuerySet", "Authenticate", "Event"]);
export function isConvexRead(message: string | Uint8Array): boolean {
  if (typeof message !== "string") return false;
  try {
    return CONVEX_READS.has((JSON.parse(message) as { type?: string }).type ?? "");
  } catch {
    return false;
  }
}

/** Convex's HTTP client sends queries as POST. A Convex query cannot write. */
export function isConvexHttpRead(method: string, url: string): boolean {
  const { hostname, pathname } = new URL(url);
  return method === "POST" && hostname.endsWith(".convex.cloud") && /^\/api\/query(_at_ts|_ts)?$/.test(pathname);
}

/**
 * Runs inside the page, before its own scripts. Plain JavaScript in a string, because bundlers
 * rewrite functions in ways that break once they are sent to a browser.
 */
export const WATCHER = `(() => {
  if (window.__anneal) return;
  const CLICKS = /^(click|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|keydown|dblclick)$/;
  const listeners = new WeakSet();
  const changedAt = new WeakMap();
  let listeningSince = 0;
  // A clock or a ticker that moved in the last second will move again by itself.
  const noisy = (target) => listeningSince - (changedAt.get(target) ?? -Infinity) < 1000;
  let phase = "settle";
  let effects = new Set();
  let delegated = false;
  const mark = (what) => { if (phase === "listen") effects.add(what); };

  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, handler, options) {
    if (CLICKS.test(type) && handler) {
      const target = this || window;
      if (target === window || target === document || target === document.body || target === document.documentElement) {
        // Playwright listens on the window too. Only the page's own code counts.
        if (!new Error().stack.includes("InjectedScript")) delegated = true;
      } else listeners.add(target);
    }
    return add.call(this, type, handler, options);
  };
  const hook = (owner, name, what) => {
    const original = owner && owner[name];
    if (typeof original !== "function") return;
    owner[name] = function (...args) { mark(what); return original.apply(this, args); };
  };
  for (const name of ["setItem", "removeItem", "clear"]) hook(window.Storage && Storage.prototype, name, "saved in the browser");
  for (const name of ["pushState", "replaceState"]) hook(window.History && History.prototype, name, "changed the address");
  for (const name of ["writeText", "write"]) hook(window.Clipboard && Clipboard.prototype, name, "copied");
  hook(window.HTMLMediaElement && HTMLMediaElement.prototype, "play", "played");
  hook(window.HTMLMediaElement && HTMLMediaElement.prototype, "pause", "paused");
  hook(window.AudioScheduledSourceNode && AudioScheduledSourceNode.prototype, "start", "played a sound");
  hook(window.HTMLInputElement && HTMLInputElement.prototype, "showPicker", "opened a picker");
  hook(window.Element && Element.prototype, "requestFullscreen", "went full screen");
  hook(window.Element && Element.prototype, "scrollIntoView", "scrolled");
  for (const name of ["open", "print", "scrollTo", "scrollBy", "postMessage"]) hook(window, name, name === "print" ? "printed" : name === "open" ? "opened a window" : "scrolled");
  hook(window.Navigator && Navigator.prototype, "share", "shared");
  if (window.CanvasRenderingContext2D) {
    for (const name of ["fillRect", "clearRect", "drawImage", "fill", "stroke", "fillText"]) hook(CanvasRenderingContext2D.prototype, name, "drew");
  }
  for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (gl) for (const name of ["drawArrays", "drawElements"]) hook(gl.prototype, name, "drew");
  }

  const see = (records) => {
    for (const { target, type, attributeName, oldValue } of records) {
      // Setting an attribute to the value it already has changes nothing.
      if (type === "attributes" && target.getAttribute(attributeName) === oldValue) continue;
      if (phase === "settle") changedAt.set(target, performance.now());
      else if (!noisy(target)) effects.add("changed the page");
    }
  };
  const options = { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true };
  const observer = new MutationObserver(see);
  observer.observe(document, options);
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attach.call(this, init);
    observer.observe(root, options);
    return root;
  };

  const HANDLERS = /^on(Click|MouseDown|MouseUp|PointerDown|PointerUp|Touch|KeyDown|DoubleClick|Press)/;
  const MARKUP = /^(on|hx-|data-hx-|x-on|@|v-on|ng-|\\(click|jsaction|phx-|wire:|data-(action|on))/;
  // These say something about the control they are on, and nothing about what is inside it.
  const OWN_MARKUP = /^(data-(controller|bs-|toggle|target|dismiss|click|trigger|command|state)|popovertarget|command|download|aria-controls|aria-haspopup|aria-expanded)/;
  const isReact = (el) => Object.keys(el).some((key) => key.startsWith("__react"));

  window.__anneal = {
    settle() { see(observer.takeRecords()); phase = "settle"; },
    listen() { see(observer.takeRecords()); effects = new Set(); listeningSince = performance.now(); phase = "listen"; },
    effects() { see(observer.takeRecords()); return [...effects]; },
    /** Whether any code could answer a click here. When in doubt, yes. */
    wired(el) {
      const react = isReact(el);
      if ([...el.attributes].some((attribute) => OWN_MARKUP.test(attribute.name))) return true;
      if (!react && delegated) return true;
      // Not started yet. Its code may still be on the way.
      if (el.closest("astro-island[ssr]")) return true;
      for (let node = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        const keys = Object.keys(node);
        // React listens on its root for the whole app. That says nothing about this one control.
        const root = keys.some((key) => key.startsWith("__reactContainer") || key.startsWith("_reactListening"));
        if (!root && (listeners.has(node) || node.onclick || node.onmousedown || node.onpointerdown)) return true;
        if (node._vei || node.__click || node.__vueParentComponent) return true;
        const props = keys.find((key) => key.startsWith("__reactProps$"));
        if (props && Object.keys(node[props]).some((name) => HANDLERS.test(name) && node[props][name])) return true;
        if ([...node.attributes].some((attribute) => MARKUP.test(attribute.name))) return true;
      }
      return Boolean(el.closest("label, summary, a[href]:not([href='#']):not([href=''])"));
    },
  };
})();`;

/** Lists the controls on a page, in reading order, with the reason some should not be pressed. */
export const LIST_CONTROLS = `(() => {
  const path = (el) => {
    const parts = [];
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      if (node === document.body) { parts.unshift("body"); break; }
      const same = [...node.parentElement.children].filter((other) => other.tagName === node.tagName);
      parts.unshift(node.tagName.toLowerCase() + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(node) + 1) + ")" : ""));
    }
    return parts.join(" > ");
  };
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 4 && box.height > 4 && style.visibility !== "hidden" && Number(style.opacity) > 0;
  };
  const clean = (text) => (text || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  // A button next to an empty box, such as "Add" beside a new item, rightly waits for text.
  const emptyField = (el) => {
    if (el.getAttribute("role") === "tab" || el.tagName === "SUMMARY") return false;
    let node = el.parentElement;
    for (let i = 0; i < 2 && node && node !== document.body && node.tagName !== "MAIN"; i++, node = node.parentElement) {
      const field = [...node.querySelectorAll("input:not([type]),input[type=text],input[type=email],input[type=url],input[type=search],input[type=number],input[type=tel],input[type=password],textarea")].find((input) => visible(input) && !input.value);
      if (field) return true;
    }
    return false;
  };
  const found = [...document.querySelectorAll("button,[role=button],[role=tab],[role=switch],[role=menuitem],summary,input[type=button],a[href='#'],a[href=''],a[href^='javascript:']")];
  return found.filter((el) => visible(el) && !el.parentElement.closest("button,[role=button],[role=tab],[role=switch],[role=menuitem]")).map((el) => {
    const tag = el.tagName;
    const label = clean(el.getAttribute("aria-label")) || clean(el.innerText) || clean(el.value) || clean(el.title) || clean(el.querySelector("img[alt]")?.alt);
    const role = el.getAttribute("role") || (tag === "BUTTON" || tag === "INPUT" ? "button" : tag === "A" ? "link" : undefined);
    let skip;
    if (el.disabled || el.getAttribute("aria-disabled") === "true" || el.closest("fieldset[disabled]")) skip = "It is switched off";
    else if (el.form && (el.type === "submit" || el.type === "reset")) skip = "It sends a form";
    else if (el.getAttribute("aria-selected") === "true" || (el.hasAttribute("aria-current") && el.getAttribute("aria-current") !== "false")) skip = "It is already selected";
    else if (tag === "A" && /\\btop\\b/i.test(label)) skip = "It scrolls to the top";
    else if (emptyField(el)) skip = "It needs something typed first";
    return { css: path(el), label: label || "Button without a name", named: Boolean(label), role, skip };
  });
})()`;

export interface FoundControl {
  css: string;
  label: string;
  named: boolean;
  role?: string;
  skip?: string;
}
