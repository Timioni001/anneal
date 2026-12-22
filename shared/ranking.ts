import { isAllowedByRobots, type RobotsRules } from "./robots";
import { checkUrl, isSameOrigin, looksStateChanging, normalizePageUrl } from "./urlSafety";

const FORM_HINT =
  /(login|log-in|signin|sign-in|signup|sign-up|register|contact|checkout|cart|search|subscribe|book|quote|account|settings)/i;
const NOT_A_PAGE =
  /\.(pdf|zip|gz|dmg|exe|png|jpe?g|gif|webp|svg|ico|css|js|mjs|json|xml|txt|rss|atom|mp[34]|webm|woff2?|ics)$/i;

export interface RankInput {
  origin: string;
  mapped: readonly string[];
  navLinks: readonly string[];
  sentryUrls: readonly string[];
  robots: RobotsRules;
  limit: number;
}
export interface RankedUrl {
  url: string;
  tier: 0 | 1 | 2 | 3 | 4;
}

/** Safe, same-origin pages in the order worth probing: Sentry, home, nav, likely forms, the rest. */
export function rankUrls(input: RankInput): { kept: RankedUrl[]; blockedByRobots: number } {
  const clean = (url: string) => normalizePageUrl(url, input.origin);
  const home = clean("/")!;
  const nav = new Set(input.navLinks.map(clean));
  const sentry = new Set(input.sentryUrls.map(clean));
  const tiers = new Map<string, RankedUrl["tier"]>();
  let blockedByRobots = 0;
  for (const raw of [...input.sentryUrls, "/", ...input.navLinks, ...input.mapped]) {
    const url = clean(raw);
    if (!url || tiers.has(url) || !isSameOrigin(url, input.origin) || !checkUrl(url).ok) continue;
    if (NOT_A_PAGE.test(new URL(url).pathname) || looksStateChanging(url)) continue;
    if (!isAllowedByRobots(input.robots, url)) {
      blockedByRobots++;
      continue;
    }
    tiers.set(url, sentry.has(url) ? 0 : url === home ? 1 : nav.has(url) ? 2 : FORM_HINT.test(url) ? 3 : 4);
  }
  const depth = (url: string) => new URL(url).pathname.split("/").filter(Boolean).length;
  const kept = [...tiers]
    .map(([url, tier]) => ({ url, tier }))
    .sort((a, b) => a.tier - b.tier || depth(a.url) - depth(b.url))
    .slice(0, input.limit);
  return { kept, blockedByRobots };
}
