import { describe, expect, it } from "vitest";
import { canonicalBytes, leakedValue, type ProofCapsule } from "../../shared/proofCapsule";
import { makeKeyPair, seal, verifySeal } from "../../shared/seal";

const capsule = (): ProofCapsule => ({
  version: 1,
  category: "broken_access_control",
  target: { origin: "https://app.test", sandboxId: "sb_1", finishedAt: 1_700_000_000_000 },
  finding: { summary: "Ada read Ben's order", markerField: "email", maskedMarker: "b…@ben.test", place: "path" },
  replay: [
    { act: "sign-in", note: "Signed in as Ada" },
    { act: "request", method: "GET", url: "https://app.test/api/orders/200", note: "Asked for Ben's order 200" },
    { act: "read", note: "Received Ben's email in the body" },
  ],
  nonce: "abc123",
  issuedAt: 1_700_000_000_500,
});

describe("canonicalBytes", () => {
  it("is independent of key order", () => {
    const a = capsule();
    const b: ProofCapsule = {
      issuedAt: a.issuedAt,
      nonce: a.nonce,
      replay: a.replay,
      finding: a.finding,
      target: a.target,
      category: a.category,
      version: a.version,
    };
    expect(canonicalBytes(a)).toEqual(canonicalBytes(b));
  });
});

describe("leakedValue", () => {
  it("catches a raw victim value that slipped into the capsule", () => {
    const bad = capsule();
    bad.finding.summary = "Ada read ben@ben.test";
    expect(leakedValue(bad, ["ben@ben.test"])).toBe("ben@ben.test");
  });
  it("passes a clean capsule", () => {
    expect(leakedValue(capsule(), ["ben@ben.test"])).toBeNull();
  });
});

describe("seal and verifySeal", () => {
  it("seals a capsule and verifies it", () => {
    const { secretKey } = makeKeyPair();
    const sealed = seal(capsule(), secretKey);
    expect(sealed.alg).toBe("ML-DSA-65");
    expect(verifySeal(sealed)).toEqual({ ok: true });
  });

  it("rejects a capsule changed after sealing", () => {
    const { secretKey } = makeKeyPair();
    const sealed = seal(capsule(), secretKey);
    sealed.capsule.finding.summary = "something else";
    const check = verifySeal(sealed);
    expect(check.ok).toBe(false);
  });

  it("rejects a forged signature", () => {
    const { secretKey } = makeKeyPair();
    const sealed = seal(capsule(), secretKey);
    const other = makeKeyPair();
    const forged = seal(capsule(), other.secretKey);
    sealed.signature = forged.signature;
    expect(verifySeal(sealed).ok).toBe(false);
  });

  it("rejects a capsule not signed by the expected key", () => {
    const { secretKey } = makeKeyPair();
    const sealed = seal(capsule(), secretKey);
    const check = verifySeal(sealed, makeKeyPair().publicKey);
    expect(check).toEqual({ ok: false, reason: "The capsule was not signed by the expected key" });
  });

  it("verifies against the matching published key", () => {
    const { secretKey, publicKey } = makeKeyPair();
    const sealed = seal(capsule(), secretKey);
    expect(verifySeal(sealed, publicKey)).toEqual({ ok: true });
  });
});
