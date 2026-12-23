import type { Severity } from "./types";

interface EmailCapsule {
  digest: string;
  summary: string;
  categoryName: string;
}

export interface EmailInput {
  /** The audited origin. */
  origin: string;
  /** Anneal's own public URL, e.g. https://anneal.app, for the links. */
  appUrl: string;
  shareSlug: string;
  findingCounts: Record<Severity, number>;
  capsules: EmailCapsule[];
}

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

const esc = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const host = (origin: string): string => {
  try {
    return new URL(origin).host.replace(/^www\./, "");
  } catch {
    return origin;
  }
};

const trimSlash = (url: string): string => url.replace(/\/+$/, "");

export function reportSubject(input: EmailInput): string {
  const total = SEVERITIES.reduce((sum, severity) => sum + input.findingCounts[severity], 0);
  if (total === 0) return `Anneal: ${host(input.origin)} looks clean`;
  return `Anneal: ${total} ${total === 1 ? "finding" : "findings"} on ${host(input.origin)}`;
}

/** A plain-text fallback for mail clients that do not show HTML. */
export function reportText(input: EmailInput): string {
  const app = trimSlash(input.appUrl);
  const lines = [
    `Security report for ${host(input.origin)}`,
    "",
    ...SEVERITIES.filter((s) => input.findingCounts[s] > 0).map((s) => `  ${input.findingCounts[s]} ${s}`),
    "",
    `Full report: ${app}/a/${input.shareSlug}`,
  ];
  if (input.capsules.length > 0) {
    lines.push("", "Verifiable proof capsules:");
    for (const capsule of input.capsules) {
      lines.push(`  - ${capsule.categoryName}: ${capsule.summary}`, `    Verify: ${app}/verify?d=${capsule.digest}`);
    }
  }
  return lines.join("\n");
}

export function reportHtml(input: EmailInput): string {
  const app = trimSlash(input.appUrl);
  const site = esc(host(input.origin));
  const counts = SEVERITIES.filter((s) => input.findingCounts[s] > 0)
    .map((s) => `<strong>${input.findingCounts[s]}</strong> ${s}`)
    .join(" &middot; ");
  const capsuleRows = input.capsules
    .map(
      (capsule) => `
      <tr>
        <td style="padding:12px 0;border-top:1px solid #eee;">
          <div style="font-weight:600;color:#111;">${esc(capsule.categoryName)}</div>
          <div style="color:#444;margin:2px 0 6px;">${esc(capsule.summary)}</div>
          <a href="${app}/verify?d=${esc(capsule.digest)}" style="color:#1b5e9b;text-decoration:none;font-size:14px;">Verify this proof &rarr;</a>
        </td>
      </tr>`,
    )
    .join("");

  return `<!doctype html><html><body style="margin:0;background:#f6f6f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#222;">
  <div style="max-width:560px;margin:0 auto;padding:24px;">
    <div style="background:#fff;border:1px solid #eee;border-radius:12px;padding:24px;">
      <h1 style="font-size:20px;margin:0 0 4px;">Security report for ${site}</h1>
      <p style="color:#666;margin:0 0 16px;font-size:14px;">Anneal audited a sandboxed copy of your app.</p>
      ${counts ? `<p style="font-size:15px;margin:0 0 16px;">${counts}</p>` : `<p style="font-size:15px;margin:0 0 16px;color:#1b5e9b;">Nothing to report.</p>`}
      <a href="${app}/a/${esc(input.shareSlug)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px;">Open the full report</a>
      ${
        input.capsules.length > 0
          ? `<h2 style="font-size:15px;margin:24px 0 0;">Verifiable proof capsules</h2>
      <p style="color:#666;font-size:13px;margin:4px 0 0;">Each confirmed break-in is sealed so anyone can verify it, offline.</p>
      <table style="width:100%;border-collapse:collapse;margin-top:8px;">${capsuleRows}</table>`
          : ""
      }
    </div>
    <p style="color:#999;font-size:12px;text-align:center;margin:16px 0 0;">Sent by Anneal because you asked for this report.</p>
  </div>
</body></html>`;
}
