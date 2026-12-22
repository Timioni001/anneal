/** Serves a repo that is only HTML files: node staticServer.mjs <folder> [--app] */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";

const root = process.argv[2]!;
/** A built app answers its own addresses, so they all get its index.html. */
const app = process.argv.includes("--app");
const port = Number(process.env.PORT ?? 3000);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

http
  .createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    const base = join(root, normalize(`/${pathname}`));
    const file = [base, `${base}.html`, join(base, "index.html")].find(
      (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
    );
    const shown = file ?? (app && !extname(pathname) ? join(root, "index.html") : undefined);
    if (!shown) return void res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    const type = TYPES[extname(shown)] ?? "application/octet-stream";
    // Every real host compresses text, so sizes without it would mislead.
    if (/^text|json|svg/.test(type) && /\bgzip\b/.test(String(req.headers["accept-encoding"]))) {
      res.writeHead(200, { "content-type": type, "content-encoding": "gzip" });
      return void res.end(gzipSync(readFileSync(shown)));
    }
    res.writeHead(200, { "content-type": type });
    createReadStream(shown).pipe(res);
  })
  .listen(port, () => console.log(`http://localhost:${port}`));
