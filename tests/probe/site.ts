import http from "node:http";
import type { AddressInfo } from "node:net";

/** A few deliberately broken pages, served only while the tests run. */
export async function startBrokenSite() {
  const seen: { method: string; url: string }[] = [];
  let fixed = false;
  const html = (body: string) => `<!doctype html><title>Fixture</title><body>${body}`;
  const pages: Record<string, () => string> = {
    "/": () => html(`<a href="/crash">a</a><a href="/dead">dead</a><a href="/logout">out</a><a href="/secret/x">s</a>`),
    "/crash": () => html(fixed ? "ok" : `<script>const cart = {}; cart.discount.amount;</script>`),
    "/api-page": () => html(`<script>fetch("${fixed ? "/ok.json" : "/api/items?c=9"}")</script>`),
    "/image": () => html(fixed ? "ok" : `<img src="/missing.png">`),
    "/logs": () => html(fixed ? "ok" : `<script>console.error("Bad state 42")</script>`),
    "/writes": () => html(`<script>fetch("/track", { method: "POST", body: "x" })</script>`),
    "/clean": () => html("fine"),
    "/ok.json": () => "{}",
  };
  const server = http.createServer((req, res) => {
    seen.push({ method: req.method!, url: req.url! });
    const path = req.url!.split("?")[0]!;
    if (path === "/api/items") return void res.writeHead(500).end("no");
    if (path === "/private") return void res.writeHead(302, { location: "http://169.254.169.254/" }).end();
    if (path === "/gone" && fixed) return void res.writeHead(200, { "content-type": "text/html" }).end(html("back"));
    if (path === "/dead" && fixed) return void res.writeHead(200).end("ok");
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
