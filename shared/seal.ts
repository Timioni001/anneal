/**
 * Seals a Proof Capsule with a post-quantum signature, and verifies a sealed one.
 *
 * Anneal holds one long-lived ML-DSA key pair. Its public key is published, so anyone can check a
 * sealed capsule without trusting Anneal and without re-running the attack. The signature is ML-DSA
 * (FIPS 204), which a quantum computer is not known to be able to forge, so a capsule stays
 * verifiable for years. The secret key lives only in the backend, never in the sandbox that runs the
 * attack and never in a capsule.
 *
 * Signing and verifying both work in the browser and in Node, so a static page can verify a capsule.
 */
import { sha3_256 } from "@noble/hashes/sha3.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { canonicalBytes, type ProofCapsule } from "./proofCapsule";

export const SEAL_ALG = "ML-DSA-65";

export interface SealedCapsule {
  capsule: ProofCapsule;
  alg: string;
  /** sha3-256 of the capsule's canonical bytes, hex. */
  digest: string;
  /** The ML-DSA signature over the digest, hex. */
  signature: string;
  /** Anneal's public key, hex, so the capsule verifies on its own. */
  publicKey: string;
}

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error("not hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export const digestOf = (capsule: ProofCapsule): Uint8Array => sha3_256(canonicalBytes(capsule));

/** Makes a fresh signing key pair. Keep the secret key out of the sandbox and out of any query. */
export function makeKeyPair(): { publicKey: string; secretKey: string } {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  return { publicKey: toHex(publicKey), secretKey: toHex(secretKey) };
}

export function seal(capsule: ProofCapsule, secretKeyHex: string): SealedCapsule {
  const secretKey = fromHex(secretKeyHex);
  const digest = digestOf(capsule);
  const signature = ml_dsa65.sign(digest, secretKey);
  return {
    capsule,
    alg: SEAL_ALG,
    digest: toHex(digest),
    signature: toHex(signature),
    publicKey: toHex(ml_dsa65.getPublicKey(secretKey)),
  };
}

export type SealCheck = { ok: true } | { ok: false; reason: string };

/** Checks a sealed capsule end to end: right algorithm, digest matches the capsule, signature holds. */
export function verifySeal(sealed: SealedCapsule, expectedPublicKey?: string): SealCheck {
  if (sealed.alg !== SEAL_ALG) return { ok: false, reason: `Unknown seal algorithm ${sealed.alg}` };
  if (expectedPublicKey && sealed.publicKey.toLowerCase() !== expectedPublicKey.toLowerCase())
    return { ok: false, reason: "The capsule was not signed by the expected key" };
  let digest: Uint8Array;
  let signature: Uint8Array;
  let publicKey: Uint8Array;
  try {
    digest = fromHex(sealed.digest);
    signature = fromHex(sealed.signature);
    publicKey = fromHex(sealed.publicKey);
  } catch {
    return { ok: false, reason: "The capsule is not well formed" };
  }
  const recomputed = digestOf(sealed.capsule);
  if (toHex(recomputed) !== sealed.digest) return { ok: false, reason: "The capsule was changed after sealing" };
  if (!ml_dsa65.verify(signature, digest, publicKey)) return { ok: false, reason: "The signature does not match" };
  return { ok: true };
}
