const TWO_PART_SUFFIX = /\.(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/i;

/** Good enough to tell a site's own hosts from an ad network. Not a public suffix list. */
function baseDomain(host: string): string {
  const labels = host.toLowerCase().split(".");
  if (labels.length <= 2 || /^[\d.]+$/.test(host) || host.startsWith("[")) return host.toLowerCase();
  return labels.slice(TWO_PART_SUFFIX.test(host) ? -3 : -2).join(".");
}

export function isThirdParty(url: string, origin: string): boolean {
  try {
    return baseDomain(new URL(url).hostname) !== baseDomain(new URL(origin).hostname);
  } catch {
    return false;
  }
}

export const pathOf = (url: string): string => {
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
};

/** Where a request points: a path on the site itself, or host and path elsewhere. */
export function resourcePath(url: string, origin: string): string {
  const parsed = new URL(url);
  return parsed.origin === new URL(origin).origin ? parsed.pathname : parsed.host + parsed.pathname;
}
