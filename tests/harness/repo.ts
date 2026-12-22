import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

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

export function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "anneal-fixture-"));
  for (const [name, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
    });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "fixture");
  return dir;
}
