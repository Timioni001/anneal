/**
 * Anneal's server-side fetch adds ":443" to the Host header when it goes through HTTPS_PROXY, and Convex-hosted sites
 * answer that with 404. This relay repeats requests for the test shop with a normal Host header, through the same
 * proxy. Everything else passes through untouched. It is only for filming behind a proxy.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import tls from "node:tls";

export function startRelay(port: number, shop: string, certs: string): void {
  const upstream = new URL(process.env.HTTPS_PROXY!);
  const inner = http.createServer((request, response) => {
    const got = spawnSync("curl", ["-s", "-m", "15", "-w", "\n%{http_code} %{content_type}", `https://${shop}${request.url}`], { encoding: "utf8" }).stdout;
    const cut = got.lastIndexOf("\n");
    const [status, ...type] = got.slice(cut + 1).split(" ");
    response.writeHead(Number(status) || 502, { "content-type": type.join(" ") }).end(got.slice(0, cut));
  });
  const secureContext = tls.createSecureContext({ key: readFileSync(`${certs}/s.key`), cert: readFileSync(`${certs}/s.crt`) });
  http
    .createServer()
    .on("connect", (request, socket) => {
      socket.on("error", () => {});
      if (request.url === `${shop}:443`) {
        socket.write("HTTP/1.1 200 OK\r\n\r\n");
        const secure = new tls.TLSSocket(socket as import("node:net").Socket, { isServer: true, secureContext });
        secure.on("error", () => {});
        inner.emit("connection", secure);
        return;
      }
      http
        .request({ host: upstream.hostname, port: upstream.port, method: "CONNECT", path: request.url!, headers: { host: request.url! } })
        .on("connect", (answer, remote) => {
          socket.write(`HTTP/1.1 ${answer.statusCode} OK\r\n\r\n`);
          remote.on("error", () => {});
          remote.pipe(socket).pipe(remote);
        })
        .on("error", () => socket.destroy())
        .end();
    })
    .listen(port, "127.0.0.1");
}
