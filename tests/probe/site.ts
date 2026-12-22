import http from "node:http";
import type { AddressInfo } from "node:net";
import { build } from "esbuild";

const REACT_APP = (fixed: boolean) => `
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
function App() {
  const [count, setCount] = useState(0);
  const [tick, setTick] = useState(0);
  // A clock and a click tracker, so the page is never quiet and always listens.
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 200); return () => clearInterval(t); }, []);
  useEffect(() => { document.addEventListener("click", () => { window.clicks = (window.clicks ?? 0) + 1; }); }, []);
  return <main>
    <p>Clock {tick}</p>
    <button onClick={() => setCount(count + 1)}>Count</button><output>{count}</output>
    <button ${fixed ? "onClick={() => setCount(count + 5)}" : ""}>Upgrade</button>
    <div onClick={() => setCount(count + 1)}><button>Inside a card</button></div>
    <button onClick={() => { const user = ${fixed ? "{}" : "undefined"}; user.name; }}>Profile</button>
    <button onClick={() => navigator.clipboard?.writeText("x")}>Copy</button>
    <button onClick={() => {}}>Empty handler</button>
  </main>;
}
createRoot(document.getElementById("root")).render(<App />);`;
const bundle = async (fixed: boolean) =>
  (
    await build({
      stdin: { contents: REACT_APP(fixed), loader: "jsx", resolveDir: process.cwd() },
      bundle: true,
      write: false,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
    })
  ).outputFiles[0]!.text;

/** A few deliberately broken pages, served only while the tests run. */
export async function startBrokenSite() {
  const seen: { method: string; url: string }[] = [];
  let fixed = false;
  const [broken, repaired] = await Promise.all([bundle(false), bundle(true)]);
  const html = (body: string) => `<!doctype html><title>Fixture</title><body>${body}`;
  const pages: Record<string, () => string> = {
    "/": () => html(`<a href="/crash">a</a><a href="/dead">dead</a><a href="/logout">out</a><a href="/secret/x">s</a>`),
    "/crash": () => html(fixed ? "ok" : `<script>const cart = {}; cart.discount.amount;</script>`),
    "/api-page": () => html(`<script>fetch("${fixed ? "/ok.json" : "/api/items?c=9"}")</script>`),
    "/image": () => html(fixed ? "ok" : `<img src="/missing.png">`),
    "/logs": () => html(fixed ? "ok" : `<script>console.error("Bad state 42")</script>`),
    "/writes": () => html(`<script>fetch("/track", { method: "POST", body: "x" })</script>`),
    "/clean": () => html("fine"),
    "/controls": () =>
      html(`<button id="menu">Menu</button><nav hidden>links</nav>
        <button id="dead">Get started</button>
        <a href="#"${fixed ? ` onclick="document.title='x'"` : ""}>Careers</a>
        <button id="crash">Totals</button>
        <button id="load">Load more</button>
        <button id="save">Save</button>
        <button id="ask">Ask</button>
        <button onclick="console.log('hm')">Log</button>
        <button disabled>Off</button>
        <button onclick="fetch('/wipe')">Delete everything</button>
        <button onclick="location.href='/logout'">Leave</button>
        <div><input id="item"><button>Add</button></div>
        <form><input name="q"><button>Search</button></form>
        <script>
          const on = (id, run) => { document.getElementById(id).onclick = run; };
          on("menu", () => { document.querySelector("nav").hidden = false; });
          on("crash", () => { ${fixed ? "" : "cart.items.length;"} });
          on("load", () => { fetch("${fixed ? "/ok.json" : "/api/items"}"); });
          on("save", async () => { const r = await fetch("/save", { method: "POST" }).catch(() => ({})); r.data.id; });
          on("ask", () => { confirm("Sure?"); });
          ${fixed ? `on("dead", () => { document.body.append("welcome"); });` : ""}
        </script>`),
    "/react": () => `<!doctype html><title>React</title><div id="root"></div><script src="/app.js"></script>`,
    "/ok.json": () => "{}",
  };
  const server = http.createServer((req, res) => {
    seen.push({ method: req.method!, url: req.url! });
    const path = req.url!.split("?")[0]!;
    if (path === "/api/items") return void res.writeHead(500).end("no");
    if (path === "/private") return void res.writeHead(302, { location: "http://169.254.169.254/" }).end();
    if (path === "/gone" && fixed) return void res.writeHead(200, { "content-type": "text/html" }).end(html("back"));
    if (path === "/dead" && fixed) return void res.writeHead(200).end("ok");
    if (path === "/app.js")
      return void res.writeHead(200, { "content-type": "text/javascript" }).end(fixed ? repaired : broken);
    const page = pages[path];
    if (!page) return void res.writeHead(404).end("missing");
    res.writeHead(200, { "content-type": "text/html" }).end(page());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://localhost:${port}`,
    host: `localhost:${port}`,
    seen,
    fix: () => (fixed = true),
    close: () => server.close(),
  };
}
