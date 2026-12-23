import { describe, expect, it, vi } from "vitest";
import type { OwnedRecord } from "../../shared/accessControl";
import { accessCapsule, type Fetcher, runAccessControl } from "../../shared/accessRun";
import { leakedValue } from "../../shared/proofCapsule";

const ada: OwnedRecord[] = [
  { url: "https://app.test/api/orders/1041", identifier: "1041", marker: "ada@ada.test", markerField: "email" },
];
const ben: OwnedRecord[] = [
  { url: "https://app.test/api/orders/1042", identifier: "1042", marker: "ben@ben.test", markerField: "email" },
];

describe("runAccessControl", () => {
  it("confirms a break-in when the attacker's answer carries the victim's marker", async () => {
    const fetchAs: Fetcher = async (url) =>
      url.includes("1042")
        ? { status: 200, body: { id: 1042, email: "ben@ben.test" } }
        : { status: 404, body: "" };
    const result = await runAccessControl(ada, ben, fetchAs);
    expect(result.attempts).toBe(1);
    expect(result.confirmed).toHaveLength(1);
    expect(result.confirmed[0]!.maskedMarker).toBe("b…@ben.test");
    expect(result.confirmed[0]!.place).toBe("path");
  });

  it("counts a 403 as blocked, not confirmed", async () => {
    const fetchAs: Fetcher = async () => ({ status: 403, body: "Forbidden" });
    const result = await runAccessControl(ada, ben, fetchAs);
    expect(result.confirmed).toHaveLength(0);
    expect(result.blocked).toBe(1);
  });

  it("treats a thrown request as inconclusive and keeps going", async () => {
    const fetchAs: Fetcher = async () => {
      throw new Error("network");
    };
    const result = await runAccessControl(ada, ben, fetchAs);
    expect(result.confirmed).toHaveLength(0);
    expect(result.inconclusive).toBe(1);
  });

  it("respects the attempt cap", async () => {
    const fetchAs = vi.fn<Fetcher>(async () => ({ status: 404, body: "" }));
    const manyAda: OwnedRecord[] = Array.from({ length: 10 }, (_, i) => ({
      url: `https://app.test/api/orders/${2000 + i}`,
      identifier: String(2000 + i),
      marker: `a${i}@ada.test`,
      markerField: "email",
    }));
    const manyBen: OwnedRecord[] = Array.from({ length: 10 }, (_, i) => ({
      url: `https://app.test/api/orders/${3000 + i}`,
      identifier: String(3000 + i),
      marker: `b${i}@ben.test`,
      markerField: "email",
    }));
    await runAccessControl(manyAda, manyBen, fetchAs, 5);
    expect(fetchAs).toHaveBeenCalledTimes(5);
  });
});

describe("accessCapsule", () => {
  it("seals the masked marker and the steps, never the raw value", () => {
    const capsule = accessCapsule(
      { url: "https://app.test/api/orders/1042", place: "path", markerField: "email", maskedMarker: "b…@ben.test" },
      "https://app.test",
      "sb_1",
      1000,
      "n1",
    );
    expect(capsule.category).toBe("broken_access_control");
    expect(capsule.replay).toHaveLength(3);
    expect(capsule.replay[1]!.url).toBe("https://app.test/api/orders/1042");
    expect(leakedValue(capsule, ["ben@ben.test"])).toBeNull();
    expect(capsule.finding.maskedMarker).toBe("b…@ben.test");
  });
});
