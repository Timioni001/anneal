import { describe, expect, it } from "vitest";
import { type EmailInput, reportHtml, reportSubject, reportText } from "../../shared/emailReport";

const base = (over: Partial<EmailInput> = {}): EmailInput => ({
  origin: "https://app.example.com",
  appUrl: "https://anneal.app/",
  shareSlug: "slug123",
  findingCounts: { critical: 1, high: 0, medium: 2, low: 0 },
  capsules: [{ digest: "abc123", summary: "A Stripe key is served to every visitor", categoryName: "Secrets Exposure" }],
  ...over,
});

describe("reportSubject", () => {
  it("counts findings", () => {
    expect(reportSubject(base())).toBe("Anneal: 3 findings on app.example.com");
  });
  it("says clean when there are none", () => {
    expect(reportSubject(base({ findingCounts: { critical: 0, high: 0, medium: 0, low: 0 }, capsules: [] }))).toContain(
      "looks clean",
    );
  });
});

describe("reportHtml", () => {
  it("links the report and each capsule's verify page, with no trailing double slash", () => {
    const html = reportHtml(base());
    expect(html).toContain("https://anneal.app/a/slug123");
    expect(html).toContain("https://anneal.app/verify?d=abc123");
    expect(html).not.toContain("anneal.app//");
  });

  it("escapes finding text so a crafted summary cannot inject markup", () => {
    const html = reportHtml(base({ capsules: [{ digest: "d", summary: "<img src=x onerror=alert(1)>", categoryName: "X" }] }));
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });
});

describe("reportText", () => {
  it("lists each capsule's verify link", () => {
    expect(reportText(base())).toContain("Verify: https://anneal.app/verify?d=abc123");
  });
});
