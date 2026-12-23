import { stepsFor, summarize } from "./grouping";
import { CAPSULE_VERSION, type CapsuleCategory, type ProofCapsule, type ReplayStep } from "./proofCapsule";
import type { RawError, SecurityKind } from "./types";

/** Which Proof Capsule category each confirmed security kind becomes. */
const CAPSULE_OF: Record<SecurityKind, CapsuleCategory> = {
  leaked_secret: "secrets_exposure",
  exposed_file: "secrets_exposure",
  exposed_data: "data_exposure",
  readable_cookie: "data_exposure",
  open_cors: "open_cors",
  open_admin: "open_admin",
};

export function securityCapsuleCategory(kind: string): CapsuleCategory | null {
  return (CAPSULE_OF as Record<string, CapsuleCategory | undefined>)[kind] ?? null;
}

/**
 * Turns one confirmed security finding into a Proof Capsule. The finding's own text is already
 * masked (secrets show as a hint, cookies by name), and `stepsFor` writes the repeatable steps, so
 * nothing secret reaches the capsule. Returns null for a kind that is not a sealed category.
 */
export function buildSecurityCapsule(
  error: RawError,
  origin: string,
  sandboxId: string,
  finishedAt: number,
  nonce: string,
): ProofCapsule | null {
  const category = securityCapsuleCategory(error.kind);
  if (!category) return null;
  const replay: ReplayStep[] = stepsFor(error, undefined).map((act, index) => ({
    act,
    ...(index === 0 && error.exchange ? { method: error.exchange.method, url: error.exchange.url } : {}),
    note: "",
  }));
  return {
    version: CAPSULE_VERSION,
    category,
    target: { origin, sandboxId, finishedAt },
    finding: {
      summary: summarize(error),
      ...(error.security?.fields?.length ? { markerField: error.security.fields.join(", ") } : {}),
      place: error.path,
    },
    replay,
    nonce,
    issuedAt: finishedAt,
  };
}
