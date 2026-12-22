import { describe, expect, it } from "vitest";
import {
  extractIdentifiers,
  judgeAccess,
  maskMarker,
  planAttempts,
  type OwnedRecord,
} from "../../shared/accessControl";

const ada: OwnedRecord = {
  url: "https://app.test/api/orders/100",
  identifier: "100",
  marker: "ada@ada.test",
  markerField: "email",
};
const ben: OwnedRecord = {
  url: "https://app.test/api/orders/200",
  identifier: "200",
  marker: "ben@ben.test",
  markerField: "email",
};

describe("maskMarker", () => {
  it("keeps an email readable without showing the local part", () => {
    expect(maskMarker("ben@ben.test")).toBe("b…@ben.test");
  });
  it("hides a short token almost entirely", () => {
    expect(maskMarker("abcd")).toBe("…");
    expect(maskMarker("secret-value")).toBe("se…ue");
  });
});

describe("judgeAccess", () => {
  it("confirms when Ada's answer carries Ben's own email", () => {
    const verdict = judgeAccess({ status: 200, body: { id: 200, email: "ben@ben.test" } }, ben);
    expect(verdict).toEqual({ outcome: "confirmed", markerField: "email", maskedMarker: "b…@ben.test" });
  });
  it("finds the marker deep inside a nested answer", () => {
    const body = { data: { order: { customer: { contact: "ben@ben.test" } } } };
    expect(judgeAccess({ status: 200, body }, ben).outcome).toBe("confirmed");
  });
  it("blocks on 403", () => {
    expect(judgeAccess({ status: 403, body: "" }, ben)).toEqual({ outcome: "blocked", reason: "It answered 403" });
  });
  it("blocks when a sign-in page comes back instead of the record", () => {
    expect(judgeAccess({ status: 200, body: "Please sign in to continue" }, ben).outcome).toBe("blocked");
  });
  it("is inconclusive when the answer succeeds but holds none of the victim's data", () => {
    expect(judgeAccess({ status: 200, body: { id: 200, email: "ada@ada.test" } }, ben).outcome).toBe("inconclusive");
  });
  it("does not confirm from a 404", () => {
    expect(judgeAccess({ status: 404, body: "not found" }, ben).outcome).toBe("blocked");
  });
  it("is inconclusive on a server error", () => {
    expect(judgeAccess({ status: 500, body: "boom" }, ben).outcome).toBe("inconclusive");
  });
});

describe("extractIdentifiers", () => {
  it("finds a numeric id in the path and swaps it", () => {
    const ids = extractIdentifiers("https://app.test/api/orders/100");
    expect(ids).toHaveLength(1);
    expect(ids[0]!.value).toBe("100");
    expect(ids[0]!.swap("200")).toBe("https://app.test/api/orders/200");
  });
  it("finds a uuid in a query and swaps it, keeping other params", () => {
    const url = "https://app.test/doc?id=3f2504e0-4f89-41d3-9a0c-0305e82c3301&tab=notes";
    const ids = extractIdentifiers(url);
    expect(ids).toHaveLength(1);
    expect(ids[0]!.place).toBe("id");
    expect(ids[0]!.swap("00000000-0000-4000-8000-000000000000")).toContain("tab=notes");
  });
  it("ignores short, word-like path parts", () => {
    expect(extractIdentifiers("https://app.test/api/orders/new")).toHaveLength(0);
  });
});

describe("planAttempts", () => {
  it("builds Ada-asks-for-Ben attempts and never Ada-asks-for-Ada", () => {
    const attempts = planAttempts([ada], [ben]);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.url).toBe("https://app.test/api/orders/200");
    expect(attempts[0]!.victim.marker).toBe("ben@ben.test");
  });
  it("makes nothing when the two accounts share no id-bearing address shape", () => {
    const flat: OwnedRecord = { url: "https://app.test/home", identifier: "", marker: "x@x.test", markerField: "email" };
    expect(planAttempts([flat], [ben])).toHaveLength(0);
  });
});
