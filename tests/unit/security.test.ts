import { describe, expect, it } from "vitest";
import { securityTerms } from "../../shared/context";
import { describePrivateFile, findPrivateData, findSecrets, readableSessionCookie } from "../../shared/security";

const id = (length: number) => "aB3dE6gH9jK2mN5pQ8sT1vW4yZ7cF0rL".repeat(4).slice(0, length);
const names = (text: string) => findSecrets(text).map((secret) => secret.name);

describe("findSecrets", () => {
  it("knows keys that must stay on the server", () => {
    expect(names(`a="${["sk", "live", id(24)].join("_")}"`)).toEqual(["Stripe secret key"]);
    expect(names(`"sk-ant-api03-${id(80)}"`)).toEqual(["Anthropic key"]);
    expect(names(`"sk-proj-${id(24)}T3BlbkFJ${id(24)}"`)).toEqual(["OpenAI key"]);
    expect(names(`"${"gh"}p_${id(36)}"`)).toEqual(["GitHub token"]);
    expect(names(`"postgres://app:${id(14)}@db.shop.io/main"`)).toEqual(["database password"]);
  });
  it("leaves alone keys that belong in the page, samples and lookalikes", () => {
    for (const text of [
      ["pk", "live", id(24)].join("_"),
      ["sk", "test", id(24)].join("_"),
      `AIza${id(35)}`,
      `${["sk", "live"].join("_")}_xxxxxxxxxxxxxxxxxxxxxxxx`,
      "postgres://user:password@localhost:5432/db",
      "postgres://username:password@host/db",
      "-----BEGIN PRIVATE KEY-----",
      "sk-button-primary-large-rounded-outline",
    ])
      expect(names(text), text).toEqual([]);
  });
  it("shows only the start and end", () => {
    const key = ["sk", "live", id(24)].join("_");
    expect(findSecrets(key)[0]!.masked).toBe(`sk_live_…${key.slice(-4)}`);
    expect(findSecrets(`postgres://app:${id(14)}@db.shop.io`)[0]!.masked).toBe("postgres://…");
  });
});

describe("findPrivateData", () => {
  const people = (extra: object) => [1, 2, 3].map((n) => ({ id: n, email: `p${n}@mail.test`, ...extra }));
  it("finds personal details of several people, and any password", () => {
    expect(findPrivateData({ data: people({ phone_number: "1" }) })).toEqual({
      fields: ["email", "phone_number"],
      records: 3,
      credentials: false,
    });
    expect(findPrivateData({ id: 1, passwordHash: "$2b$10$abcdef" })).toMatchObject({ credentials: true, records: 1 });
  });
  it("leaves alone team lists, contact details, form labels and empty fields", () => {
    expect(findPrivateData(people({ name: "Ada" }))).toBeNull();
    expect(findPrivateData({ email: "hello@shop.test", phone: "1", address: "Main St" })).toBeNull();
    expect(findPrivateData({ login: { email: "Email", password: "Password" } })).toBeNull();
    expect(findPrivateData(people({ phone: null }))).toBeNull();
  });
});

describe("other checks", () => {
  it("reads names from a settings file, never values", () => {
    expect(describePrivateFile("/.env", "API_SECRET=hunter22\nVITE_X=1")).toBe(
      "the server's settings, including API_SECRET",
    );
    expect(describePrivateFile("/.env", "VITE_X=1\nPORT=3000")).toBeNull();
    expect(describePrivateFile("/.env", "<!doctype html>A_B_C=1")).toBeNull();
    expect(describePrivateFile("/.git/config", "[core]\n\tbare = false")).toMatch(/source code/);
  });
  it("names a sign-in cookie that scripts can read", () => {
    expect(readableSessionCookie("connect.sid=s%3Aabcdefghijklmnop; Path=/")).toBe("connect.sid");
    expect(readableSessionCookie("connect.sid=s%3Aabcdefghijklmnop; Path=/; HttpOnly")).toBeNull();
    expect(readableSessionCookie("csrf_token=abcdefghijklmnopqrst")).toBeNull();
    expect(readableSessionCookie("ph_session=abcdefghijklmnopqrst")).toBeNull();
  });
  it("searches the repo for where it comes from", () => {
    expect(securityTerms("/a.js sends every visitor a Stripe secret key (sk_live_…9fQ2)", "/a.js")).toContain(
      "sk_live_",
    );
    expect(securityTerms("Any script on the page can read the sign-in cookie sid", "/")).toContain("sid");
  });
});
