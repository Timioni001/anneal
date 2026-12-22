"use node";
import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction, Socket } from "node:net";
import tls from "node:tls";
import { checkResolvedAddresses, checkUrl } from "../../shared/urlSafety";
import { AuditError } from "./errors";

/**
 * Resolves and checks the host at connection time, so the address that was checked
 * is the address that gets used. A second DNS answer cannot slip a private one in.
 */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 4);
    const check = checkResolvedAddresses(addresses.map((a) => a.address));
    if (!check.ok) return callback(new AuditError(check.reason), "", 4);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export interface SafeResponse {
  url: string;
  status: number;
  body: string;
}

/** Opens a tunnel when the deployment can only reach the internet through HTTPS_PROXY. */
async function openTunnel(proxy: URL, url: URL): Promise<Socket> {
  // The proxy resolves the name again itself, so this check comes first.
  await new Promise<void>((resolve, reject) => {
    safeLookup(url.hostname, { all: true }, (error) => (error ? reject(error) : resolve()));
  });
  const target = `${url.hostname}:${url.port || 443}`;
  return await new Promise((resolve, reject) => {
    http
      .request({
        host: proxy.hostname,
        port: proxy.port || 80,
        method: "CONNECT",
        path: target,
        headers: { host: target },
        timeout: 15_000,
      })
      .on("connect", (response, socket) => {
        if (response.statusCode === 200) return resolve(tls.connect({ socket, servername: url.hostname }));
        socket.destroy();
        reject(new Error(`the outbound proxy answered ${response.statusCode}`));
      })
      .on("error", reject)
      .end();
  });
}

async function getOnce(url: URL, maxBytes: number): Promise<SafeResponse & { location?: string }> {
  const proxy = process.env.HTTPS_PROXY;
  const tunnel = proxy && url.protocol === "https:" ? await openTunnel(new URL(proxy), url) : null;
  return await new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).get(
      url,
      {
        ...(tunnel ? { createConnection: () => tunnel } : { lookup: safeLookup }),
        timeout: 15_000,
        headers: { "user-agent": "Mozilla/5.0 (compatible; AnnealBot/1.0)", accept: "*/*" },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () =>
          resolve({
            url: url.toString(),
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
            ...(response.headers.location ? { location: response.headers.location } : {}),
          });
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size > maxBytes) {
            finish();
            response.destroy();
          }
        });
        response.on("end", finish);
        response.on("error", reject);
      },
    );
    const total = setTimeout(() => request.destroy(new Error("timed out")), 20_000);
    request.on("close", () => clearTimeout(total));
    request.on("timeout", () => request.destroy(new Error("timed out")));
    request.on("error", reject);
  });
}

/** A GET for URLs people give us. Each redirect is checked like the first URL. */
export async function safeGet(input: string, maxBytes = 512_000): Promise<SafeResponse> {
  let current = input;
  for (let hop = 0; hop < 6; hop++) {
    const check = checkUrl(current);
    if (!check.ok) throw new AuditError(check.reason);
    const response = await getOnce(check.url, maxBytes);
    if (response.status < 300 || response.status >= 400 || !response.location) return response;
    current = new URL(response.location, check.url).toString();
  }
  throw new AuditError("That URL redirects too many times.");
}
