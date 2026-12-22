/**
 * Writes the example app: node example.mjs <folder>
 * A small shop that is slow in the ways real ones are: photos straight from a camera,
 * scripts that hold up the page, and a sort that does far too much work.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";

const root = process.argv[2]!;
const MUGS = [
  ["Harbour", 24, "#2f6f8f"],
  ["Ember", 28, "#c4562a"],
  ["Moss", 22, "#5b7a45"],
  ["Slate", 26, "#54606e"],
  ["Wheat", 21, "#c9a45c"],
  ["Plum", 30, "#74405f"],
] as const;
const file = (name: string) => `images/${name.toLowerCase()}.jpg`;

const page = (title: string, body: string, scripts = "", cart = "") => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <script src="/js/stats.js"></script>
    <script src="/js/catalogue.js"></script>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <header>
      <a href="/">Kiln &amp; Co</a>
      <nav><a href="/about">About</a>${cart}</nav>
    </header>
${body}
    <footer>Kiln &amp; Co is an example shop. Nothing here is for sale.</footer>
${scripts}  </body>
</html>
`;

const FILES: Record<string, string> = {
  "package.json": `${JSON.stringify(
    { name: "kiln-shop", private: true, type: "module", scripts: { start: "node server.js", test: "node --test" } },
    null,
    2,
  )}\n`,
  "server.js": `import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg" };
const port = process.env.PORT ?? 3000;

http
  .createServer((req, res) => {
    const path = normalize(decodeURIComponent(req.url.split("?")[0]));
    const file = [path, path + ".html", join(path, "index.html")]
      .map((name) => join("public", name))
      .find((name) => existsSync(name) && statSync(name).isFile());
    if (!file) return res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  })
  .listen(port, () => console.log("http://localhost:" + port));
`,
  "public/index.html": page(
    "Kiln & Co: mugs made by hand",
    `    <section class="hero">
      <img src="/images/hero.jpg" alt="Mugs drying on a shelf" />
      <h1>Mugs made by hand</h1>
      <p>Thrown, glazed and fired in small batches.</p>
    </section>
    <main>
      <div class="tools">
        <button id="cheap" type="button">Cheapest first</button>
        <button id="name" type="button">By name</button>
      </div>
      <ul id="mugs">
${MUGS.map(
  ([name, price]) => `        <li data-name="${name}" data-price="${price}">
          <img src="/${file(name)}" alt="${name} mug" />
          <h2>${name}</h2>
          <p>$${price}</p>
          <button class="add" type="button">Add ${name} to cart</button>
        </li>`,
).join("\n")}
      </ul>
      <p id="stock"></p>
    </main>`,
    `    <script src="/js/shop.js"></script>\n`,
    ` <button id="cart" type="button">Cart (0)</button>`,
  ),
  "public/about.html": page(
    "About Kiln & Co",
    `    <main>
      <h1>About the workshop</h1>
      <img src="/images/workshop.jpg" alt="The workshop" />
      <p>Every mug takes eleven days from clay to shelf.</p>
      <button id="more" type="button">Read more</button>
      <p id="story" hidden>We started in a garage with one wheel and a borrowed kiln.</p>
    </main>`,
    `    <script>
      document.getElementById("more").addEventListener("click", () => {
        document.getElementById("story").hidden = false;
      });
    </script>\n`,
  ),
  "public/style.css": `body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #2a2420; background: #fbf7f2; }
header { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; }
header a { color: inherit; font-weight: 600; text-decoration: none; }
button { font: inherit; padding: 10px 14px; border: 1px solid #2a2420; border-radius: 8px; background: none; color: inherit; }
.hero img, main > img { display: block; width: 100%; height: 300px; object-fit: cover; }
.hero h1, .hero p, main > * { margin-inline: 16px; }
main > img { width: calc(100% - 32px); }
.tools { display: flex; gap: 8px; margin-block: 24px; }
ul { list-style: none; padding: 0; display: grid; gap: 24px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
li img { display: block; width: 100%; height: 240px; object-fit: cover; border-radius: 12px; }
footer { padding: 32px 16px; font-size: 14px; }
`,
  "public/js/stats.js": `// Works out some numbers about past orders. Runs before anything is on the screen.
window.orderStats = (() => {
  const orders = Array.from({ length: 6000 }, (_, i) => ({ id: (i * 7919) % 6000, total: (i * 31) % 97 }));
  let repeats = 0;
  for (const a of orders) for (const b of orders) if (a.id !== b.id && a.total === b.total && a.id + 1 === b.id) repeats++;
  return { count: orders.length, repeats };
})();
`,
  "public/js/catalogue.js": `// Sorts the catalogue by comparing everything with everything, one swap at a time.
window.sortBy = function (items, key) {
  const list = items.slice();
  for (let i = 0; i < list.length; i++)
    for (let j = 0; j < list.length - 1; j++)
      if (key(list[j]) > key(list[j + 1])) [list[j], list[j + 1]] = [list[j + 1], list[j]];
  return list;
};
window.stock = window.sortBy(Array.from({ length: 2200 }, (_, i) => (i * 7919) % 2203), (n) => n);
`,
  "public/js/shop.js": `const list = document.getElementById("mugs");
const cart = document.getElementById("cart");
let count = 0;

const order = (key) => list.append(...window.sortBy([...list.children], key));
document.getElementById("cheap").addEventListener("click", () => order((li) => Number(li.dataset.price)));
document.getElementById("name").addEventListener("click", () => order((li) => li.dataset.name));
for (const button of document.querySelectorAll(".add"))
  button.addEventListener("click", () => {
    cart.textContent = "Cart (" + ++count + ")";
  });
cart.addEventListener("click", () => {
  document.getElementById("stock").textContent = count ? "Your cart has " + count + " in it." : "Your cart is empty.";
});
document.getElementById("stock").textContent = window.stock.length + " mugs in stock, from " + window.orderStats.count + " orders.";
`,
  "test/shop.test.js": `import assert from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const window = {};
vm.runInNewContext(readFileSync("public/js/catalogue.js", "utf8"), { window });
vm.runInNewContext(readFileSync("public/js/stats.js", "utf8"), { window });

test("sortBy puts the smallest first and leaves its input alone", () => {
  const input = [3, 1, 2];
  assert.deepEqual([...window.sortBy(input, (n) => n)], [1, 2, 3]);
  assert.deepEqual(input, [3, 1, 2]);
});
test("order stats keep their numbers", () => {
  assert.equal(window.orderStats.count, 6000);
  assert.equal(window.stock.length, 2200);
});
`,
};

/** A soft picture with camera-like grain, which is what makes real photos heavy. */
async function photo(path: string, colour: string, width: number, height: number, shape: string): Promise<void> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 300 200">
<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#f3e7d8"/><stop offset="1" stop-color="#d8c2a6"/></linearGradient>
<linearGradient id="m"><stop stop-color="${colour}"/><stop offset="1" stop-color="${colour}" stop-opacity=".7"/></linearGradient></defs>
<rect width="300" height="200" fill="url(#g)"/><rect y="150" width="300" height="50" fill="#b89470"/>${shape}</svg>`;
  // The same grain every time. Each machine makes its own copy, and a patch from one has to fit the others.
  const noise = Buffer.alloc(width * height * 3);
  let seed = width + colour.charCodeAt(1) * 1000 + colour.charCodeAt(3);
  for (let i = 0; i < noise.length; i += 3) {
    let value = 128;
    for (let n = 0; n < 3; n++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      value += ((seed >>> 16) / 65536 - 0.5) * 28;
    }
    noise.fill(value, i, i + 3);
  }
  const grain = await sharp(noise, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toBuffer();
  mkdirSync(dirname(path), { recursive: true });
  await sharp(Buffer.from(svg))
    .composite([{ input: grain, blend: "soft-light" }])
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88 })
    .toFile(path);
}
const mug = (x: number, y: number, size: number) =>
  `<g transform="translate(${x} ${y}) scale(${size})"><path d="M34 12h10a10 10 0 0 1 0 20H34" fill="none" stroke="url(#m)" stroke-width="5"/><path d="M0 0h36v34a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8z" fill="url(#m)"/><ellipse cx="18" cy="1" rx="18" ry="4" fill="#3a2a20" opacity=".5"/></g>`;

for (const [name, text] of Object.entries(FILES)) {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), text);
}
await photo(
  join(root, "public/images/hero.jpg"),
  "#a5552f",
  2400,
  1600,
  mug(30, 95, 1.3) + mug(115, 95, 1.3) + mug(200, 95, 1.3),
);
await photo(join(root, "public/images/workshop.jpg"), "#54606e", 2000, 1333, mug(120, 90, 1.5));
for (const [name, , colour] of MUGS)
  await photo(join(root, "public", file(name)), colour, 1500, 1000, mug(95, 60, 2.2));

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=anneal", "-c", "user.email=anneal@localhost", "-c", "commit.gpgsign=false", ...args],
    {
      cwd: root,
      env: { ...process.env, GIT_AUTHOR_DATE: "2026-12-21T00:00:00Z", GIT_COMMITTER_DATE: "2026-12-21T00:00:00Z" },
    },
  );
git("init", "-q");
git("add", "-A");
git("commit", "-qm", "Kiln & Co, the example shop");
