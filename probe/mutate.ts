/**
 * Makes one kind of change to the repo in the current folder: node mutate.mjs <config.json>
 * Prints what it did as JSON. Nothing here needs a model. The judge decides whether a change was any good.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import sharp from "sharp";
import type { Operator, SeenImage } from "../shared/evolve";

export interface MutateConfig {
  operator: Operator;
  /** 1 is the hottest. Hot changes are bolder and touch more. */
  heat: number;
  images: SeenImage[];
}
export interface MutateOutput {
  title: string;
  changed: string[];
}

const { operator, heat, images } = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as MutateConfig;
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1e8 })
  .split("\0")
  .filter((file) => file && !/(^|\/)(node_modules|dist|build|\.next|tests?|__tests__|e2e)\//.test(file));
const MARKUP = new Set([".html", ".jsx", ".tsx", ".vue", ".svelte", ".astro"]);
const markup = tracked.filter((file) => MARKUP.has(extname(file)) && statSync(file).size < 400_000);

/** Image services such as /_next/image carry the real file in "url". */
const fileName = (src: string): string => {
  const inner = /[?&]url=([^&]+)/.exec(src)?.[1];
  return basename(decodeURIComponent((inner ? decodeURIComponent(inner) : src).split("?")[0]!));
};
/** Bundlers add a hash to file names, so "hero-3f2a1c9b.png" is still hero.png. */
const same = (src: string, file: string): boolean => {
  const name = fileName(src);
  const ext = extname(file);
  const stem = basename(file, ext);
  return (
    name === basename(file) ||
    (name.startsWith(`${stem}-`) && name.endsWith(ext)) ||
    (name.startsWith(`${stem}.`) && name.endsWith(ext))
  );
};

function edit(files: readonly string[], change: (text: string) => string): string[] {
  return files.filter((file) => {
    const before = readFileSync(file, "utf8");
    const after = change(before);
    if (after !== before) writeFileSync(file, after);
    return after !== before;
  });
}
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** Every <img> tag, with the attributes a change may look at. A ">" inside a JSX expression does not end the tag. */
const IMG = /<img\b(?:[^>{"']|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*>/g;
const addTo = (tag: string, attributes: string) =>
  tag.replace(/\s*\/?>$/, (end) => ` ${attributes}${end.trim() === "/>" ? " />" : ">"}`);
const names = (tag: string, image: SeenImage) => tag.includes(fileName(image.src));

async function shrink(): Promise<MutateOutput> {
  const quality = Math.round(82 - 26 * heat);
  const changed: string[] = [];
  let saved = 0;
  for (const file of tracked) {
    const type = extname(file).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".webp"].includes(type)) continue;
    const before = readFileSync(file);
    if (before.length < 12_000) continue;
    const shown = images.filter((image) => same(image.src, file)).map((image) => image.shownWidth);
    // Twice the size it is shown at keeps it sharp on a good screen.
    const width = shown.length > 0 && Math.max(...shown) > 0 ? Math.max(...shown) * 2 : 1920;
    try {
      const small = sharp(before).rotate().resize({ width, withoutEnlargement: true });
      const after = await (
        type === ".png"
          ? small.png({ palette: true, quality, effort: 8 })
          : type === ".webp"
            ? small.webp({ quality })
            : small.jpeg({ quality, mozjpeg: true })
      ).toBuffer();
      if (after.length > before.length * 0.9) continue;
      writeFileSync(file, after);
      saved += before.length - after.length;
      changed.push(file);
    } catch {
      // Not an image this library can read. It stays as it is.
    }
  }
  return { title: `Shrank ${plural(changed.length, "image")} by ${Math.round(saved / 1024)} KB`, changed };
}

function run(): MutateOutput | Promise<MutateOutput> {
  if (operator === "images") return shrink();
  if (operator === "lazy") {
    const top = images.filter((image) => image.aboveFold || image.hero);
    const below = images.filter((image) => !top.some((other) => other.src === image.src));
    let count = 0;
    const changed = edit(markup, (text) =>
      text.replace(IMG, (tag) => {
        if (/\bloading=/.test(tag) || top.some((image) => names(tag, image))) return tag;
        // Hot: every image that is not known to be at the top. Cool: only the ones seen further down.
        if (heat < 0.5 && !below.some((image) => names(tag, image))) return tag;
        count++;
        return addTo(tag, 'loading="lazy" decoding="async"');
      }),
    );
    return { title: `Made ${plural(count, "image")} wait until the visitor scrolls near`, changed };
  }
  if (operator === "defer") {
    let count = 0;
    const changed = edit(
      markup.filter((file) => file.endsWith(".html")),
      (text) =>
        text.replace(/<script\b[^>]*\bsrc=[^>]*>/g, (tag) => {
          if (/\b(async|defer|type=["']?module)\b/.test(tag)) return tag;
          count++;
          return tag.replace(/>$/, " defer>");
        }),
    );
    return {
      title: count === 1 ? "Let the page show before a script runs" : `Let the page show before ${count} scripts run`,
      changed,
    };
  }
  if (operator === "fonts") {
    const changed = edit(
      tracked.filter((file) => MARKUP.has(extname(file)) || /\.(css|scss)$/.test(file)),
      (text) =>
        text
          .replace(/(https:\/\/fonts\.googleapis\.com\/css2?\?[^"')\s]+)/g, (url: string) =>
            url.includes("display=") ? url : `${url}${url.includes("&amp;") ? "&amp;" : "&"}display=swap`,
          )
          .replace(/@font-face\s*\{[^}]*\}/g, (block) =>
            block.includes("font-display") ? block : block.replace(/;?\s*\}$/, "; font-display: swap; }"),
          ),
    );
    return { title: "Show text at once and swap in the font later", changed };
  }
  if (operator === "hero") {
    const heroes = images.filter((image) => image.hero);
    const changed = edit(markup, (text) =>
      text.replace(IMG, (tag) => {
        if (/fetchpriority/i.test(tag) || !heroes.some((image) => names(tag, image))) return tag;
        return addTo(tag.replace(/\s+loading=(["'])lazy\1/, ""), 'fetchPriority="high"');
      }),
    );
    return { title: "Load the main image first", changed };
  }
  throw new Error(`mutate: unknown operator ${operator}`);
}

const result = await run();
process.stdout.write(`\n@@${JSON.stringify(result)}`);
