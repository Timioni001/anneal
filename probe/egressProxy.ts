import { lookup } from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import { checkResolvedAddresses, checkUrl } from "../shared/urlSafety";

export interface EgressProxy {
  url: string;
  /** Hosts refused because they are private. */
  refused: Set<string>;
  close(): void;
}

/**
 * All browser traffic leaves through this proxy. It resolves each host itself,
 * refuses private addresses and connects to the exact address it checked. That
 * covers redirects, subresources and DNS answers that change between lookups,
 * none of which a check on the first URL can catch.
 */
export async function startEgressProxy(allowHosts: readonly string[]): Promise<EgressProxy> {
  const allowed = new Set(allowHosts);
  const refused = new Set<string>();
  const upstream = process.env.HTTPS_PROXY ? new URL(process.env.HTTPS_PROXY) : null;

  async function resolve(host: string, port: number): Promise<string | null> {
    const bare = host.replace(/^\[|\]$/g, "");
    // Dev servers may listen on ::1 or 127.0.0.1 only. Connecting by name tries both.
    if (allowed.has(`${host}:${port}`)) return bare;
    if (!checkUrl(`http://${host}`).ok) {
      refused.add(host);
      return null;
    }
    const addresses = (await lookup(bare, { all: true })).map((a) => a.address);
    if (!checkResolvedAddresses(addresses).ok) {
      refused.add(host);
      return null;
    }
    return addresses[0]!;
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const target = new URL(req.url ?? "");
        const port = Number(target.port || 80);
        const address = await resolve(target.hostname, port);
        if (!address || target.protocol !== "http:") return void res.writeHead(403).end();
        const headers: http.IncomingHttpHeaders = { ...req.headers, host: target.host };
        delete headers["proxy-connection"];
        const out = http.request(
          { host: address, port, method: req.method, path: target.pathname + target.search, headers },
          (answer) => {
            res.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(res);
          },
        );
        out.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
        req.pipe(out);
      } catch {
        res.writeHead(502).end();
      }
    })();
  });

  server.on("connect", (req, client: net.Socket, head) => {
    client.on("error", () => client.destroy());
    void (async () => {
      try {
        const target = new URL(`http://${req.url}`);
        const port = Number(target.port || 443);
        const address = await resolve(target.hostname, port);
        if (!address) return void client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        const local = allowed.has(`${target.hostname}:${port}`);
        const viaUpstream = upstream && !local;
        const socket = viaUpstream
          ? net.connect(Number(upstream.port || 80), upstream.hostname)
          : net.connect(port, address);
        socket.on("error", () => client.destroy());
        client.on("close", () => socket.destroy());
        socket.on("close", () => client.destroy());
        socket.once("connect", () => {
          if (viaUpstream) {
            // The upstream proxy answers the CONNECT, and that answer goes straight to the browser.
            socket.write(`CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\n\r\n`);
          } else {
            client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          }
          socket.write(head);
          socket.pipe(client);
          client.pipe(socket);
        });
      } catch {
        client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
      }
    })();
  });

  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as net.AddressInfo;
  return { url: `http://127.0.0.1:${port}`, refused, close: () => server.close() };
}
