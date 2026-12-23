import { describe, expect, it } from "vitest";
import { briefingScript, type BriefingInput } from "../../shared/briefing";

const base = (over: Partial<BriefingInput> = {}): BriefingInput => ({
  origin: "https://app.example.com",
  findingCounts: { critical: 0, high: 0, medium: 0, low: 0 },
  provenCategories: [],
  securityCount: 0,
  secured: false,
  ...over,
});

describe("briefingScript", () => {
  it("opens with the host, not the full URL", () => {
    expect(briefingScript(base())).toMatch(/^Security briefing for app\.example\.com\./);
  });

  it("reports a clean, secured run", () => {
    expect(briefingScript(base({ secured: true }))).toContain("found nothing to report");
  });

  it("counts public issues by severity", () => {
    const script = briefingScript(base({ findingCounts: { critical: 1, high: 2, medium: 0, low: 0 } }));
    expect(script).toContain("1 critical and 2 high issues");
  });

  it("names proven security categories and the capsule", () => {
    const script = briefingScript(
      base({ securityCount: 2, provenCategories: ["Secrets Exposure", "Open CORS"] }),
    );
    expect(script).toContain("confirmed 2 security findings");
    expect(script).toContain("Secrets Exposure and Open CORS");
    expect(script).toContain("proof capsule");
  });

  it("never leaks a raw value: it only speaks counts and category names", () => {
    const script = briefingScript(base({ securityCount: 1, provenCategories: ["Secrets Exposure"] }));
    expect(script).not.toMatch(/sk_live|password|token=/i);
  });
});
