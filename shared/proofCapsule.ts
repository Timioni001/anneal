/**
 * A Proof Capsule is Anneal's record of one confirmed break-in.
 *
 * It is not a claim that a bug might exist. It is the exact, replayable evidence that the auditor
 * actually broke in inside a sealed sandbox: the steps it took, which category the break-in is, and a
 * masked marker proving it reached data it should not have. The capsule is then sealed (see seal.ts)
 * with a post-quantum signature, so anyone can verify offline that Anneal issued it and that not one
 * byte has changed, and can replay the steps to see the break-in again. No secret or victim value is
 * ever placed in a capsule: only field names and a masked marker.
 *
 * This module is pure. It defines the capsule and turns it into the exact bytes that get signed, so a
 * verifier anywhere rebuilds the same bytes and reaches the same answer.
 */

export const CAPSULE_VERSION = 1;

/** One step a verifier can replay to reproduce the break-in. Never carries a credential or a secret. */
export interface ReplayStep {
  /** "sign-in", "request", "read". A plain word for the report. */
  act: string;
  method?: string;
  url?: string;
  /** What this step showed, in plain English. No secret values. */
  note: string;
}

export const CAPSULE_CATEGORIES = [
  "broken_access_control",
  "token_forgery",
  "secrets_exposure",
  "data_exposure",
  "open_admin",
  "open_cors",
] as const;
export type CapsuleCategory = (typeof CAPSULE_CATEGORIES)[number];

/** The plain-English name of each category, for reports and the verify page. */
export const CATEGORY_NAMES: Record<CapsuleCategory, string> = {
  broken_access_control: "Broken Access Control",
  token_forgery: "Token Forgery",
  secrets_exposure: "Secrets Exposure",
  data_exposure: "Data Exposure",
  open_admin: "Open Admin",
  open_cors: "Open CORS",
};

export interface ProofCapsule {
  version: number;
  category: CapsuleCategory;
  /** Which sealed sandbox this ran against, so a capsule is tied to one run. */
  target: { origin: string; sandboxId: string; finishedAt: number };
  finding: {
    summary: string;
    /** The field that proved the break-in, e.g. "email". Never its value. */
    markerField?: string;
    /** The masked marker, e.g. "b…@ben.test". Never the real value. */
    maskedMarker?: string;
    place?: string;
  };
  replay: ReplayStep[];
  /** Random, so two identical findings still get distinct capsules. */
  nonce: string;
  issuedAt: number;
}

/** Sorts object keys everywhere, so the same capsule always serializes to the same string. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/** The exact bytes that get hashed and signed. Rebuilt identically by any verifier. */
export function canonicalBytes(capsule: ProofCapsule): Uint8Array {
  return new TextEncoder().encode(stableStringify(capsule));
}

/** The one-line form a verifier prints back, so a person can read what they are checking. */
export function describeCapsule(capsule: ProofCapsule): string {
  return `${CATEGORY_NAMES[capsule.category]} on ${capsule.target.origin}: ${capsule.finding.summary}`;
}

/**
 * A safety net before sealing: no forbidden value (a real marker, a secret) may appear anywhere in the
 * capsule. Returns the first value that leaked, or null when the capsule is clean.
 */
export function leakedValue(capsule: ProofCapsule, forbidden: readonly string[]): string | null {
  const haystack = stableStringify(capsule).toLowerCase();
  for (const value of forbidden) {
    const needle = value.trim().toLowerCase();
    if (needle.length >= 4 && haystack.includes(needle)) return value;
  }
  return null;
}
