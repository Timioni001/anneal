import { describe, expect, it } from "vitest";
import {
  checkRepoUrl,
  checkResolvedAddresses,
  checkUrl,
  isPublicIp,
  isSameOrigin,
  looksStateChanging,
  normalizeOrigin,
  normalizePageUrl,
} from "../../shared/urlSafety";

describe("checkUrl", () => {
  it.each(["https://example.com", "http://example.com/a?b=1", "example.com", "example.com:8443/x", "https://8.8.8.8"])(
    "accepts %s",
    (url) => expect(checkUrl(url).ok).toBe(true),
  );
  it.each([
    "",
    "ftp://example.com",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://localhost",
    "http://localhost:3000",
    "http://LOCALHOST.",
    "http://app.localhost",
    "http://127.0.0.1",
    "http://2130706433",
    "http://0x7f.1",
    "http://0177.0.0.1",
    "http://0.0.0.0",
    "http://10.0.0.1",
    "http://172.16.4.4",
    "http://192.168.1.1",
    "http://169.254.169.254/latest/meta-data",
    "http://100.100.100.200",
    "http://metadata.google.internal",
    "http://[::1]",
    "http://[::ffff:127.0.0.1]",
    "http://[::ffff:a9fe:a9fe]",
    "http://[fe80::1]",
    "http://[fd00:ec2::254]",
    "http://[64:ff9b::7f00:1]",
    "http://printer",
    "http://nas.local",
    "https://user:pass@example.com",
    "http://exa mple.com",
  ])("refuses %s", (url) => expect(checkUrl(url).ok).toBe(false));
});

describe("resolved addresses", () => {
  it("accepts public answers", () =>
    expect(checkResolvedAddresses(["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]).ok).toBe(true));
  it("refuses when any answer is private", () =>
    expect(checkResolvedAddresses(["93.184.216.34", "10.0.0.5"]).ok).toBe(false));
  it("refuses an empty answer", () => expect(checkResolvedAddresses([]).ok).toBe(false));
  it.each(["224.0.0.1", "255.255.255.255", "198.18.0.1", "192.0.2.1", "ff02::1", "2001:db8::1", "nonsense"])(
    "treats %s as not public",
    (ip) => expect(isPublicIp(ip)).toBe(false),
  );
});

describe("normalization", () => {
  it("reduces a URL to its origin", () =>
    expect(normalizeOrigin("https://EXAMPLE.com:443/a?b#c")).toBe("https://example.com"));
  it("gives one form per page", () =>
    expect(normalizePageUrl("/a/?utm_source=x&b=2&a=1#top", "https://e.com")).toBe("https://e.com/a?a=1&b=2"));
  it("drops links that are not web pages", () => expect(normalizePageUrl("mailto:a@b.c")).toBeNull());
  it("compares origins strictly", () => {
    expect(isSameOrigin("https://e.com/a", "https://e.com")).toBe(true);
    expect(isSameOrigin("https://e.com.evil.com", "https://e.com")).toBe(false);
    expect(isSameOrigin("http://e.com", "https://e.com")).toBe(false);
  });
  it.each(["https://e.com/logout", "https://e.com/cart?add-to-cart=4", "https://e.com/item?action=delete"])(
    "never follows %s",
    (url) => expect(looksStateChanging(url)).toBe(true),
  );
  it("follows normal pages", () => expect(looksStateChanging("https://e.com/blog/deleted-scenes")).toBe(false));
});

describe("checkRepoUrl", () => {
  it.each(["https://github.com/a/b", "github.com/a/b.git", "https://www.github.com/a/b/"])("accepts %s", (url) =>
    expect(checkRepoUrl(url)).toMatchObject({ ok: true, url: "https://github.com/a/b" }),
  );
  it.each([
    "https://gitlab.com/a/b",
    "https://github.com.evil.com/a/b",
    "https://token@github.com/a/b",
    "git@github.com:a/b.git",
    "https://github.com/a",
    "https://github.com/a/b/tree/main",
    "https://github.com/a/..",
    "https://github.com/a/b;rm",
    "file:///github.com/a/b",
  ])("refuses %s", (url) => expect(checkRepoUrl(url).ok).toBe(false));
});
