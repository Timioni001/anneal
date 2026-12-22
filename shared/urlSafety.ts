import ipaddr from "ipaddr.js";

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

const BLOCKED_HOSTS = new Set([
  "localhost",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "kubernetes.default.svc",
]);
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home.arpa", ".corp", ".onion"];

/**
 * True only for addresses on the public internet. Everything ipaddr.js does not
 * class as plain unicast (loopback, private, link-local, carrier NAT, metadata,
 * multicast, reserved, ...) is refused. IPv4 hidden inside IPv6 is unwrapped first.
 */
export function isPublicIp(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!ipaddr.isValid(bare)) return false;
  const ip = ipaddr.parse(bare);
  if (ip.kind() === "ipv4") return ip.range() === "unicast";
  const v6 = ip as ipaddr.IPv6;
  if (v6.isIPv4MappedAddress()) return v6.toIPv4Address().range() === "unicast";
  // NAT64 and 6to4 can carry a private IPv4 address. Neither is a normal web host.
  return v6.range() === "unicast";
}

/** Checks everything that can be decided without DNS. */
export function checkUrl(input: string): UrlCheck {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: "Enter a URL." };
  if (trimmed.length > 2048) return { ok: false, reason: "That URL is too long." };
  const withScheme =
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^[^/:]+:\d+(\/|$)/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, reason: "That is not a valid URL. Try something like https://example.com." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http and https URLs can be audited." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Remove the username and password from the URL." };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const isIp = host.startsWith("[") || ipaddr.isValid(host);
  if (isIp) {
    if (!isPublicIp(host)) return { ok: false, reason: "That address is on a private network." };
    return { ok: true, url };
  }
  if (BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: "That address is on a private network." };
  }
  if (!host.includes(".")) {
    return { ok: false, reason: "Use a full public domain, like example.com." };
  }
  return { ok: true, url };
}

/** Every resolved address must be public. One private answer is enough to refuse. */
export function checkResolvedAddresses(addresses: readonly string[]): UrlCheck | { ok: true } {
  if (addresses.length === 0) return { ok: false, reason: "That domain does not resolve." };
  if (!addresses.every(isPublicIp)) {
    return { ok: false, reason: "That domain points to a private network." };
  }
  return { ok: true };
}

/** `https://Example.com:443/a?b#c` becomes `https://example.com`. */
export function normalizeOrigin(url: URL | string): string {
  return new URL(url).origin.toLowerCase();
}

/** One canonical form per page, so the same page is never probed twice. */
export function normalizePageUrl(input: string, base?: string): string | null {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid|ref)$/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.toString();
}

export function isSameOrigin(candidate: string, origin: string): boolean {
  try {
    return normalizeOrigin(candidate) === normalizeOrigin(origin);
  } catch {
    return false;
  }
}

const STATE_CHANGING_PATH =
  /(^|[/_-])(log-?out|sign-?out|delete|remove|unsubscribe|destroy|deactivate|add-to-cart|checkout\/complete)([/_-]|$)/i;

/** GET is not always harmless. Links that look like actions are never followed. */
export function looksStateChanging(url: string): boolean {
  const parsed = new URL(url);
  return (
    STATE_CHANGING_PATH.test(parsed.pathname) ||
    ["add-to-cart", "delete", "logout"].some((key) => parsed.searchParams.has(key)) ||
    /^(delete|remove|logout)$/i.test(parsed.searchParams.get("action") ?? "")
  );
}

export type RepoCheck = { ok: true; owner: string; repo: string; url: string } | { ok: false; reason: string };

/** Heal mode takes public github.com repositories and nothing else. */
export function checkRepoUrl(input: string): RepoCheck {
  const reason = "Use a public GitHub repo URL, like https://github.com/owner/repo.";
  let url: URL;
  try {
    url = new URL(input.trim().replace(/^(?=github\.com\/)/i, "https://"));
  } catch {
    return { ok: false, reason };
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    return { ok: false, reason };
  }
  if (!/^(www\.)?github\.com$/i.test(url.hostname)) return { ok: false, reason };
  const parts = url.pathname.split("/").filter(Boolean);
  const owner = parts[0];
  const repo = parts[1]?.replace(/\.git$/i, "");
  if (parts.length !== 2 || !owner || !repo) return { ok: false, reason };
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(owner)) return { ok: false, reason };
  if (!/^[\w.-]{1,100}$/.test(repo) || /^\.+$/.test(repo)) return { ok: false, reason };
  return { ok: true, owner, repo, url: `https://github.com/${owner}/${repo}` };
}

export type RepoPlace =
  { ok: true; url: string; name: string; branch?: string; folder?: string } | { ok: false; reason: string };

/** The same rule, and also an address like github.com/owner/repo/tree/main/apps/web for one folder of a repo. */
export function checkRepoPlace(input: string): RepoPlace {
  const match = /^(.*?github\.com\/[^/?#]+\/[^/?#]+)(?:\/tree\/([^/?#]+)((?:\/[^/?#]+)*))?\/?$/i.exec(input.trim());
  const base = checkRepoUrl(match?.[1] ?? input);
  if (!base.ok) return base;
  const branch = match?.[2];
  const folder = match?.[3]?.slice(1);
  const safe = (part: string) => /^[\w@.()[\]-]+$/.test(part) && !/^\.+$/.test(part) && !part.startsWith("-");
  if ((branch && !safe(branch)) || (folder && !folder.split("/").every(safe)))
    return { ok: false, reason: "That branch or folder name cannot be used. Try the address of the repo itself." };
  return {
    ok: true,
    url: base.url,
    name: `${base.owner}/${base.repo}${folder ? `/${folder}` : ""}`,
    ...(branch ? { branch } : {}),
    ...(folder ? { folder } : {}),
  };
}
