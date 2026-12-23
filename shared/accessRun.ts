import {
  type Attempt,
  judgeAccess,
  type OwnedRecord,
  planAttempts,
  type ProbeResponse,
} from "./accessControl";
import { CAPSULE_VERSION, type ProofCapsule, type ReplayStep } from "./proofCapsule";

/** A confirmed Broken Access Control break-in, reduced to what the capsule needs. */
export interface AccessFinding {
  /** The address the attacker asked for, with the victim's id in it. */
  url: string;
  /** Where the id sat: "path" or a query key. */
  place: string;
  markerField: string;
  maskedMarker: string;
}

export interface RunResult {
  confirmed: AccessFinding[];
  attempts: number;
  blocked: number;
  inconclusive: number;
}

/** Makes the attacker's request for one address and returns the status and decoded body. */
export type Fetcher = (url: string) => Promise<ProbeResponse>;

/**
 * Runs the planned IDOR attempts signed in as the attacker, and confirms a finding only when the
 * answer really carries the victim's marker. Caps the number of requests, keeps one finding per
 * (place, field), and never throws: a failed request counts as inconclusive. Pure but for `fetchAs`.
 */
export async function runAccessControl(
  attacker: readonly OwnedRecord[],
  victim: readonly OwnedRecord[],
  fetchAs: Fetcher,
  limit = 40,
): Promise<RunResult> {
  const attempts: Attempt[] = planAttempts(attacker, victim).slice(0, Math.max(0, limit));
  const result: RunResult = { confirmed: [], attempts: attempts.length, blocked: 0, inconclusive: 0 };
  const seen = new Set<string>();
  for (const attempt of attempts) {
    let response: ProbeResponse;
    try {
      response = await fetchAs(attempt.url);
    } catch {
      result.inconclusive++;
      continue;
    }
    const verdict = judgeAccess(response, attempt.victim);
    if (verdict.outcome === "confirmed") {
      const key = `${attempt.place}:${verdict.markerField}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.confirmed.push({
        url: attempt.url,
        place: attempt.place,
        markerField: verdict.markerField,
        maskedMarker: verdict.maskedMarker,
      });
    } else if (verdict.outcome === "blocked") {
      result.blocked++;
    } else {
      result.inconclusive++;
    }
  }
  return result;
}

/**
 * Turns a confirmed IDOR finding into a Proof Capsule. It holds the masked marker and the steps to
 * repeat the break-in, never the victim's raw value.
 */
export function accessCapsule(
  finding: AccessFinding,
  origin: string,
  sandboxId: string,
  finishedAt: number,
  nonce: string,
): ProofCapsule {
  const replay: ReplayStep[] = [
    { act: "Signed in as the attacker's own account", note: "A second account Anneal created in the sandbox" },
    {
      act: "Asked for another account's record",
      method: "GET",
      url: finding.url,
      note: `Changed the ${finding.place} id to the victim's`,
    },
    {
      act: "Received the victim's data",
      note: `The answer carried the victim's ${finding.markerField} (${finding.maskedMarker})`,
    },
  ];
  return {
    version: CAPSULE_VERSION,
    category: "broken_access_control",
    target: { origin, sandboxId, finishedAt },
    finding: {
      summary: `One account read another account's record through the ${finding.place} id`,
      markerField: finding.markerField,
      maskedMarker: finding.maskedMarker,
      place: finding.place,
    },
    replay,
    nonce,
    issuedAt: finishedAt,
  };
}
