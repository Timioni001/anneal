/**
 * Broken Access Control (IDOR) proof logic.
 *
 * The cyber auditor signs in as two accounts of the app's own making, Ada and Ben, inside a sealed
 * sandbox. It reads which private records each one is handed, then, still signed in as Ada, asks for
 * one of Ben's records. A finding is confirmed only when Ada's browser actually receives a value that
 * is Ben's alone. Everything here is pure: given the two accounts' answers, it decides real or not.
 *
 * No value a victim holds is ever returned to a query or stored. Only field names and a masked marker.
 */

/** A private record a signed-in account received, reduced to what identifies it. */
export interface OwnedRecord {
  /** The address that returned it. */
  url: string;
  /** The identifier in that address, e.g. "123" in /api/orders/123 or ?id=123. */
  identifier: string;
  /** A value in the body that this account alone should see, such as its email. Used as the marker. */
  marker: string;
  /** The field the marker came from, e.g. "email". For the report, never the value. */
  markerField: string;
}

/** The answer the attacker's browser got when it asked for the victim's record. */
export interface ProbeResponse {
  status: number;
  /** The decoded body, parsed when it was JSON, otherwise the raw text. */
  body: unknown;
}

export type AccessVerdict =
  | { outcome: "confirmed"; markerField: string; maskedMarker: string }
  | { outcome: "blocked"; reason: string }
  | { outcome: "inconclusive"; reason: string };

/** Shows the two ends of a marker and hides the middle, so a report never carries the real value. */
export function maskMarker(marker: string): string {
  const value = marker.trim();
  if (value.length <= 4) return "…";
  const at = value.indexOf("@");
  // An email keeps its first letter and its domain, because the domain is rarely the secret.
  if (at > 0) return `${value[0]}…${value.slice(at)}`;
  return `${value.slice(0, 2)}…${value.slice(-2)}`;
}

/** Does the attacker's answer contain the victim's marker anywhere inside it? */
function bodyHolds(body: unknown, marker: string, budget = 20_000): boolean {
  const needle = marker.trim().toLowerCase();
  if (needle === "") return false;
  const walk = (node: unknown): boolean => {
    if (budget-- <= 0) return false;
    if (typeof node === "string") return node.toLowerCase().includes(needle);
    if (typeof node === "number" || typeof node === "boolean") return String(node).toLowerCase() === needle;
    if (!node || typeof node !== "object") return false;
    return Object.values(node as Record<string, unknown>).some(walk);
  };
  return walk(body);
}

/** The words an app uses when it correctly turns the attacker away. */
const REFUSED =
  /\b(unauthori[sz]ed|forbidden|access denied|not allowed|no permission|must (be )?(sign|log)|please (sign|log)|forbidden|403|401)\b/i;

/**
 * Decides whether asking for the victim's record as the attacker was a real break-in.
 * Confirmed only when the answer is a success and carries the victim's own marker.
 */
export function judgeAccess(response: ProbeResponse, victim: OwnedRecord): AccessVerdict {
  const { status, body } = response;
  if (status === 401 || status === 403) return { outcome: "blocked", reason: `It answered ${status}` };
  if (status === 404) return { outcome: "blocked", reason: "The record was not returned (404)" };
  if (status >= 500) return { outcome: "inconclusive", reason: `The app errored (${status})` };
  if (status >= 300) return { outcome: "inconclusive", reason: `It redirected (${status})` };
  if (typeof body === "string" && REFUSED.test(body) && !bodyHolds(body, victim.marker))
    return { outcome: "blocked", reason: "It showed a sign-in or refusal page" };
  if (status >= 200 && status < 300 && bodyHolds(body, victim.marker))
    return { outcome: "confirmed", markerField: victim.markerField, maskedMarker: maskMarker(victim.marker) };
  return { outcome: "inconclusive", reason: "The victim's data was not in the answer" };
}

/** A path segment or whole query value that looks like a record id: a number, or a uuid/long token. */
const NUMERIC = /^\d{1,19}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_ID = /^[A-Za-z0-9_-]{16,}$/;
const looksLikeId = (value: string): boolean => NUMERIC.test(value) || UUID.test(value) || LONG_ID.test(value);

/** Every identifier in an address, each with a function that rebuilds the address with a new id. */
export interface Identifier {
  value: string;
  /** Where it sits, for the report: "path" or the query key. */
  place: string;
  swap(to: string): string;
}

export function extractIdentifiers(rawUrl: string): Identifier[] {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return [];
  }
  const found: Identifier[] = [];
  const segments = url.pathname.split("/");
  segments.forEach((segment, index) => {
    if (!looksLikeId(segment)) return;
    found.push({
      value: segment,
      place: "path",
      swap(to) {
        const next = new URL(url.href);
        const parts = next.pathname.split("/");
        parts[index] = encodeURIComponent(to);
        next.pathname = parts.join("/");
        return next.href;
      },
    });
  });
  for (const [key, value] of url.searchParams) {
    if (!looksLikeId(value)) continue;
    found.push({
      value,
      place: key,
      swap(to) {
        const next = new URL(url.href);
        next.searchParams.set(key, to);
        return next.href;
      },
    });
  }
  return found;
}

/**
 * Builds the break-in attempts: for each of Ada's addresses that carries an id Ben also owns,
 * the same address with Ben's id put in. Only ids that differ are tried, so Ada never asks for her own.
 */
export interface Attempt {
  url: string;
  victim: OwnedRecord;
  place: string;
}
export function planAttempts(attacker: readonly OwnedRecord[], victim: readonly OwnedRecord[]): Attempt[] {
  const attempts: Attempt[] = [];
  const seen = new Set<string>();
  for (const mine of attacker) {
    for (const identifier of extractIdentifiers(mine.url)) {
      for (const theirs of victim) {
        if (theirs.identifier === identifier.value || theirs.marker === mine.marker) continue;
        const url = identifier.swap(theirs.identifier);
        if (url === mine.url || seen.has(`${url} ${theirs.marker}`)) continue;
        seen.add(`${url} ${theirs.marker}`);
        attempts.push({ url, victim: theirs, place: identifier.place });
      }
    }
  }
  return attempts;
}
