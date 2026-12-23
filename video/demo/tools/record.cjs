/**
 * Films every clip from the running product. Needs tools/stage.ts, `npm run dev` and a 3840x2160 X display.
 *   DISPLAY=:77 PROFILE=dir node tools/record.cjs prepare | broken | fixed
 * Clips go to raw/, and their timing, clicks and cursor paths to raw/<clip>.json. Actions are timed to the narration.
 */
const { chromium } = require("playwright");
const { ConvexHttpClient } = require("convex/browser");
const { anyApi } = require("convex/server");
const { spawn, execFileSync, execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const HERE = path.resolve(__dirname, "..");
const RAW = path.join(HERE, "raw");
const APP = "http://localhost:5173";
const SHOP = process.env.SHOP_HOST;
const PROFILE = process.env.PROFILE;
const LEAD = 0.4;
const timing = JSON.parse(fs.readFileSync(path.join(HERE, "build/timing.json"), "utf8"));
/** When a word is spoken, in seconds from the start of its scene. */
const said = (scene, word, nth = 0) => LEAD + timing[scene].words.filter((w) => w.text.replace(/[^\w']/g, "").toLowerCase() === word)[nth].start;
const sleep = (ms) => new Promise((done) => setTimeout(done, Math.max(0, ms)));
const statePath = path.join(RAW, "state.json");
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {};
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 1));

let page;
let cursor = { x: 1500, y: 880 };

class Clip {
  events = [];
  constructor(name) { this.name = name; }
  async start() {
    this.ffmpeg = spawn("ffmpeg", ["-y", "-f", "x11grab", "-draw_mouse", "0", "-framerate", "30", "-video_size", "3840x2160", "-i", process.env.DISPLAY,
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-g", "30", "-pix_fmt", "yuv420p", path.join(RAW, `${this.name}.mp4`)]);
    let output = "";
    await new Promise((done) => this.ffmpeg.stderr.on("data", (data) => { output += data; if (/start: [\d.]+/.test(output) && /frame=\s*[1-9]/.test(output)) done(); }));
    this.began = Number(/start: ([\d.]+)/.exec(output)[1]);
    await sleep(400);
    this.zero = Date.now() / 1000;
    this.first = { ...cursor };
    return this;
  }
  now() { return Date.now() / 1000 - this.zero; }
  at(t) { return sleep((t - this.now()) * 1000); }
  async move(x, y, ms = 550) {
    const from = { ...cursor };
    const t = this.now();
    this.events.push({ kind: "move", t, ms, from, to: { x, y } });
    for (;;) {
      const p = Math.min(1, ((this.now() - t) * 1000) / ms);
      const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
      cursor = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
      await page.mouse.move(cursor.x, cursor.y);
      if (p === 1) break;
      await sleep(16);
    }
  }
  async to(locator, ms, dx = 0.5, dy = 0.5) {
    const box = await locator.boundingBox();
    await this.move(box.x + box.width * dx, box.y + box.height * dy, ms);
  }
  async click(count = 1) {
    this.events.push({ kind: "click", t: this.now(), ...cursor });
    await page.mouse.click(cursor.x, cursor.y, { clickCount: count, delay: 40 });
  }
  async type(text, perSecond = 11) {
    for (const letter of text) { const t = Date.now(); await page.keyboard.type(letter); await sleep(1000 / perSecond - (Date.now() - t)); }
  }
  async scroll(dy, ms) {
    const start = Date.now(); let done = 0;
    while (Date.now() - start < ms) {
      const p = (Date.now() - start) / ms; const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      const step = Math.round(dy * e - done); done += step; if (step) await page.mouse.wheel(0, step); await sleep(16);
    }
    if (Math.round(dy - done)) await page.mouse.wheel(0, Math.round(dy - done));
  }
  mark(name) { this.events.push({ kind: "mark", t: this.now(), name }); }
  async stop(length) {
    await this.at(length + 0.4);
    this.ffmpeg.stdin.write("q");
    await new Promise((done) => this.ffmpeg.on("close", done));
    fs.writeFileSync(path.join(RAW, `${this.name}.json`), JSON.stringify({ clip: this.name, offset: this.zero - this.began, length: this.now(), first: this.first, events: this.events }, null, 1));
    console.log(this.name, "offset", (this.zero - this.began).toFixed(2), "marks", this.events.filter((e) => e.kind === "mark").map((e) => `${e.name}@${e.t.toFixed(2)}`).join(" "));
  }
}
const film = (name) => new Clip(name).start();
const place = async (x, y) => { cursor = { x, y }; await page.mouse.move(x, y); };
const open = async (url, wait = 1500) => { await page.goto(url); await sleep(wait); };
const tab = (name) => page.getByRole("tab", { name: new RegExp(`^${name}`) });

async function browser() {
  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: false, viewport: null, acceptDownloads: true, ignoreDefaultArgs: ["--enable-automation"],
    permissions: ["clipboard-read", "clipboard-write"],
    args: ["--kiosk", "--window-position=0,0", "--window-size=1920,1080", "--force-device-scale-factor=2", "--test-type", "--hide-scrollbars", "--no-first-run"],
  });
  page = context.pages()[0];
  page.on("pageerror", (error) => console.log("PAGE ERROR", String(error)));
  return context;
}

async function terminal(name, length, after) {
  const cwd = path.join(RAW, "term");
  const tmux = (...args) => execFileSync("tmux", ["-u", "-L", "film", ...args], { encoding: "utf8" });
  fs.writeFileSync(path.join(RAW, "tmux.conf"), "set -g status off\nset -g default-terminal xterm-256color\n");
  const xterm = spawn("xterm", ["-u8", "-fa", "Geist Mono", "-fs", "37", "-bg", "#0a0706", "-fg", "#fdf8f5", "-cr", "#ff6a1f", "-b", "70", "+sb", "-geometry", "112x35+0+0",
    "-xrm", "xterm*color2: #85bdec", "-xrm", "xterm*color1: #ff8a70", "-xrm", "xterm*borderWidth: 0", "-e",
    "tmux", "-u", "-L", "film", "-f", path.join(RAW, "tmux.conf"), "new", "-s", "film", "-c", cwd, "bash --norc --noprofile"], { env: { ...process.env, PS1: "$ ", TERM: "xterm-256color", LC_ALL: "C.UTF-8" }, stdio: "ignore" });
  await sleep(2000);
  tmux("send-keys", "-t", "film", "PS1='\\[\\e[38;5;208m\\]$\\[\\e[0m\\] '; clear", "Enter");
  await sleep(700);
  const clip = await film(name);
  await clip.at(0.5);
  for (const letter of "npx playwright test") { tmux("send-keys", "-t", "film", "-l", letter); await sleep(80); }
  await sleep(200);
  tmux("send-keys", "-t", "film", "Enter");
  clip.mark("enter");
  for (;;) { const text = tmux("capture-pane", "-p", "-t", "film"); if (/\d (passed|failed)/.test(text)) { console.log(text.trim().slice(-300)); break; } await sleep(50); if (clip.now() > 25) throw new Error(text); }
  clip.mark("done");
  await clip.stop(clip.now() + after);
  tmux("kill-server");
  xterm.kill();
}

const jobs = {
  /** Adds the shop, proves it is ours, runs the audit whose results are shown. */
  async prepare() {
    const context = await browser();
    await open(APP);
    const clientId = await page.evaluate(() => Object.entries(localStorage).find(([k]) => /client/i.test(k))[1]);
    const convex = new ConvexHttpClient("http://127.0.0.1:3210");
    const siteId = await convex.mutation(anyApi.sites.createSite, { url: SHOP, clientId });
    const { token } = await convex.mutation(anyApi.sites.requestVerification, { siteId, clientId });
    execSync(process.env.SET_TOKEN + " " + token, { stdio: "ignore", shell: "/bin/bash" });
    await sleep(4000);
    await convex.mutation(anyApi.sites.checkVerification, { siteId, clientId });
    for (let i = 0; i < 20; i++) { await sleep(1000); const s = await convex.query(anyApi.sites.getSite, { siteId, clientId }); if (s.ownerVerified) { Object.assign(state, { siteId, clientId }); save(); console.log("verified"); break; } }
    if (!state.siteId) throw new Error("not verified");
    await context.close();
  },
  async broken() {
    const context = await browser();
    // 3a: the address goes in
    await open(APP, 2500);
    await place(1180, 860);
    let clip = await film("c03a");
    const box = page.getByLabel("Your site");
    await clip.at(0.5); await clip.to(box, 600, 0.3); await clip.click(); await clip.at(1.4);
    await clip.type(SHOP);
    await clip.at(clip.now() + 0.5); await clip.to(page.getByRole("button", { name: "Start Watch audit" }), 500); await sleep(150);
    clip.mark("start"); await clip.click();
    await clip.stop(clip.now() + 0.4);
    // 3b: the browser visit
    await page.waitForURL(/\/a\//); state.audit = page.url().split("?")[0]; save();
    await tab("Pages").click();
    await page.getByRole("heading", { level: 1, name: "Opening every page" }).waitFor();
    await place(1000, 760);
    clip = await film("c03b");
    const row = page.locator("a[target=_blank]").filter({ hasText: /^\/contact$/ });
    await clip.at(1.5); await clip.to(row, 650, 0.03);
    await clip.stop(11);
    await page.getByText("5 problems found").waitFor({ timeout: 90000 });
    await page.reload(); await sleep(2500);

    // 4: the findings
    await open(state.audit, 2500); await place(1150, 330);
    clip = await film("c04");
    const finding = (text) => page.locator("a[href*='/f/']").filter({ hasText: text });
    for (const [word, text, nth] of [["shop's", "app.js", 0], ["settings", ".env", 0], ["admin", "/admin", 0], ["customers'", "/api/orders", 0]]) {
      await clip.at(said("s04", word, nth) - 0.45); await clip.to(finding(text), 500, 0.72, 0.6);
    }
    await clip.stop(17);
    // 1: the opening
    await place(1180, 330);
    clip = await film("c01");
    await clip.at(said("s01", "proof") - 0.9); await clip.to(tab("Proofs"), 550); await clip.at(said("s01", "proof")); await clip.click();
    await clip.at(clip.now() + 0.7); await clip.move(1010, 640, 650);
    await clip.stop(9);
    // 5a: download a proof
    await open(state.audit, 2000); await place(1010, 560);
    clip = await film("c05a");
    await clip.at(0.4); await clip.to(tab("Proofs"), 550); await clip.click();
    const save1 = page.getByRole("button", { name: "Download proof" }).first(); await sleep(400);
    await clip.at(said("s05", "small") - 0.8); await clip.to(save1, 600); await clip.at(said("s05", "file"));
    const wait = page.waitForEvent("download"); await clip.click();
    const file = path.join(RAW, "proof.json"); await (await wait).saveAs(file);
    await clip.stop(8.5);
    const proof = fs.readFileSync(file, "utf8");
    // 5b, 6 and 7: the verifier, in one take
    await open(`${APP}/verify`, 2000);
    await page.evaluate((text) => navigator.clipboard.writeText(text), proof);
    const area = page.locator("textarea"); await place(1330, 700);
    clip = await film("c05b");
    await clip.at(0.3); await clip.to(area, 600, 0.45, 0.45); await clip.click();
    await clip.at(3.6); clip.mark("paste"); await page.keyboard.press("Control+V");
    await clip.at(4.6); await clip.move(1290, 620, 650);
    await clip.at(11); clip.mark("edit");
    const at = await area.boundingBox();
    const lines = proof.split("\n"); const line = lines.findIndex((l) => l.includes('"summary"')); const column = lines[line].indexOf("secret") + 3;
    const wide = await page.evaluate(() => { const c = document.createElement("canvas").getContext("2d"); const s = getComputedStyle(document.querySelector("textarea")); c.font = `${s.fontSize} ${s.fontFamily}`; return { w: c.measureText("m".repeat(100)).width / 100, h: parseFloat(s.lineHeight), p: parseFloat(s.paddingLeft) + 1 }; });
    await clip.move(at.x + wide.p + column * wide.w, at.y + wide.p + (line + 0.5) * wide.h, 600);
    await page.mouse.wheel(0, -4000);
    await clip.at(12.1); await clip.click(); await page.mouse.dblclick(cursor.x, cursor.y);
    console.log("selected:", await area.evaluate((a) => a.value.slice(a.selectionStart, a.selectionEnd)));
    await clip.at(12.75); clip.mark("change"); await clip.type("public", 10);
    await clip.at(14.2); await clip.move(1290, 620, 600);
    await clip.stop(22);
    // 8: one finding
    await open(state.audit, 2000); await finding("app.js").click(); await page.waitForURL(/\/f\//); await page.evaluate(() => scrollTo(0, 0)); await sleep(1500); await place(1000, 700);
    clip = await film("c08");
    await clip.at(said("s08", "see") - 0.6); await clip.move(1300, 395, 600);
    await clip.at(said("s08", "next") - 0.5); await clip.move(1300, 520, 500);
    await clip.at(said("s08", "comes") - 0.2); const get = page.getByRole("button", { name: "Download" }); await clip.to(get, 600); await clip.at(said("s08", "test"));
    const wait2 = page.waitForEvent("download"); await clip.click();
    fs.mkdirSync(path.join(RAW, "term"), { recursive: true }); await (await wait2).saveAs(path.join(RAW, "term/repro.spec.js"));
    fs.rmSync(path.join(RAW, "term/node_modules"), { force: true }); fs.symlinkSync(path.resolve(HERE, "../../node_modules"), path.join(RAW, "term/node_modules"));
    await clip.stop(9.5);
    // 9: the dead button
    await open(state.audit, 2000); await place(900, 620);
    clip = await film("c09");
    await clip.at(0.5); await clip.to(tab("Buttons"), 550); await clip.click(); await sleep(300);
    await clip.at(said("s09", "discount") - 0.6); await clip.to(page.getByText("Apply discount", { exact: true }), 600, 0.5, 0.6);
    await clip.stop(10);
    // 2: the shop, then what Anneal offers instead of a screenshot
    await open(`https://${SHOP}/`, 2000); await place(1000, 420);
    clip = await film("c02a");
    const add = page.getByRole("button", { name: "Add for $16" });
    await clip.at(0.8); await clip.to(add, 700); await clip.at(1.9); await clip.click(); await clip.at(3); await clip.move(960, 860, 650);
    await clip.stop(6);
    await open(APP, 1500);
    await page.mouse.move(960, 500); const heading = page.getByText("Hand over proof, not a screenshot");
    const y = (await heading.boundingBox()).y; await page.evaluate((to) => scrollTo(0, to), y - 760); await sleep(900); await place(1080, 420);
    clip = await film("c02b");
    await clip.at(0.4); await clip.scroll(360, 1100); await clip.at(2); await clip.move(1000, 560, 650);
    await clip.stop(8);
    await context.close();
    // 11a: the test on the broken shop
    await terminal("c11a", 0, 3.5);
  },
  async term() { await terminal("c11a", 0, 3.5); },
  async termfixed() { await terminal("c11b", 0, 5); },
  async fixed() {
    const context = await browser();
    await open(state.audit, 2500); await place(1000, 420);
    let clip = await film("c10a");
    await clip.at(said("s10", "run") - 0.7); await clip.to(page.getByRole("button", { name: "Run it again" }), 600); await clip.at(said("s10", "run") + 0.15); await clip.click();
    await clip.stop(clip.now() + 0.8);
    await page.waitForURL((url) => !url.href.startsWith(state.audit)); state.after = page.url().split("?")[0]; save();
    await tab("Pages").click(); await place(1000, 760);
    clip = await film("c10b");
    await page.getByText("Nothing broke").first().waitFor({ timeout: 90000 }); clip.mark("done");
    await clip.at(clip.now() + 0.8); await clip.move(1130, 480, 650);
    await clip.stop(clip.now() + 8);
    await open(state.after, 2500); await place(1130, 480);
    clip = await film("c12"); await clip.at(0.8); await clip.move(1000, 700, 700); await clip.stop(9);
    await context.close();
    await terminal("c11b", 0, 5);
  },
};
fs.mkdirSync(RAW, { recursive: true });
jobs[process.argv[2]]().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
