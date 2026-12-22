import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";

/** A tiny app with the same two bugs as pages of the-internet.herokuapp.com, and a button that does nothing. Test input, not a demo. */
const FILES: Record<string, string> = {
  "package.json": JSON.stringify(
    { name: "fixture", private: true, type: "module", scripts: { start: "node server.js", test: "node --test" } },
    null,
    2,
  ),
  "server.js": `import http from "node:http";
import { readFileSync, existsSync } from "node:fs";

const PAGES = { "/": "home", "/javascript_error": "error", "/broken_images": "images", "/login": "login" };

http
  .createServer((req, res) => {
    const page = PAGES[req.url.split("?")[0]];
    const file = page ? \`pages/\${page}.html\` : \`static\${req.url.split("?")[0]}\`;
    if (req.url.includes("..") || !existsSync(file)) return res.writeHead(404).end("Not found");
    res.writeHead(200, { "content-type": page ? "text/html" : file.endsWith(".svg") ? "image/svg+xml" : "text/javascript" });
    res.end(readFileSync(file));
  })
  .listen(process.env.PORT ?? 3000, () => console.log("listening on port 3000"));
`,
  "pages/home.html": '<!doctype html><title>Home</title><h1>Home</h1>\n<button id="start">Get started</button>\n',
  "pages/login.html": "<!doctype html><title>Login</title><form><input name=user></form>\n",
  "pages/error.html": `<!doctype html>
<title>Page with JavaScript errors on load</title>
<script src="/load.js"></script>
<body onload="loadError()">
  <p id="notice">Welcome</p>
</body>
`,
  "pages/images.html": `<!doctype html>
<title>Broken images</title>
<h3>Broken Images</h3>
<img src="asdf.jpg" />
<img src="hjkl.jpg" />
<img src="avatar.svg" />
`,
  "static/avatar.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>`,
  "static/load.js": `function loadError() {
  var xx = document.propertyThatDoesNotExist.xyz;
  document.getElementById("notice").dataset.ready = String(xx);
}
`,
  "test/pages.test.js": `import test from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";

test("the page still marks the notice as ready", () => {
  assert.match(readFileSync("static/load.js", "utf8"), /dataset\\.ready/);
});
`,
};

/** A small React app with a build step, a photo that is far too big and work that blocks the page. */
const REACT: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "react-fixture",
      private: true,
      type: "module",
      scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
      dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
      devDependencies: { vite: "^8.0.0" },
    },
    null,
    2,
  ),
  ".gitignore": "node_modules\ndist\n",
  "index.html": `<!doctype html>
<html lang="en"><head><title>Field notes</title><meta name="viewport" content="width=device-width" /></head>
<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>
`,
  "src/main.jsx": `import { createElement } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(createElement(App));
`,
  "src/App.jsx": `import React, { useState } from "react";
import photo from "./photo.jpg";

function slowSum() {
  let total = 0;
  for (let i = 0; i < 6e7; i++) total += i % 7;
  return total;
}
const sum = slowSum();

export default function App() {
  const [saved, setSaved] = useState(0);
  return (
    <main>
      <h1>Field notes</h1>
      <img src={photo} alt="A hillside" width="380" height="250" />
      <p>Notes from {sum > 0 ? "every" : "no"} walk this year.</p>
      <button onClick={() => setSaved(saved + 1)}>Saved {saved} times</button>
    </main>
  );
}
`,
};

export async function makeRepo(name: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "anneal-fixture-"));
  const react = name === "react";
  if (react) {
    const size = { width: 2400, height: 1580 };
    const noise = Buffer.alloc(size.width * size.height * 3, 0);
    for (let i = 0; i < noise.length; i++) noise[i] = 90 + ((Math.imul(i, 2654435761) >>> 24) % 60);
    mkdirSync(join(dir, "src"));
    await sharp(noise, { raw: { ...size, channels: 3 } })
      .jpeg({ quality: 80 })
      .toFile(join(dir, "src/photo.jpg"));
  }
  for (const [name, text] of Object.entries(react ? REACT : FILES)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      // Every machine clones the same commit.
      env: { ...process.env, GIT_AUTHOR_DATE: "2026-12-21T00:00:00Z", GIT_COMMITTER_DATE: "2026-12-21T00:00:00Z" },
    });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "fixture");
  return dir;
}
