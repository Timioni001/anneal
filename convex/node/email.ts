"use node";
import { v } from "convex/values";
import { reportHtml, reportSubject, reportText } from "../../shared/emailReport";
import { userError } from "../access";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { requireEnv } from "./errors";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Emails the owner this audit's report and the verify link for each sealed proof capsule, through
 * Resend. Owner-only. Needs RESEND_API_KEY in the environment; RESEND_FROM is optional and defaults
 * to Resend's shared test sender (which only reaches your own address until you verify a domain).
 */
export const emailReport = action({
  args: { auditId: v.id("audits"), to: v.string(), clientId: v.string() },
  returns: v.object({ sent: v.boolean() }),
  handler: async (ctx, { auditId, to, clientId }) => {
    if (!EMAIL.test(to)) throw userError("bad_email", "That does not look like an email address.");
    await ctx.runMutation(internal.sponsors.claim, { auditId, clientId, what: "email" });
    const data = await ctx.runQuery(internal.sponsors.emailData, { auditId });
    if (!data) throw userError("gone", "That audit is gone.");
    const capsules = await ctx.runQuery(internal.sponsors.emailCapsules, { auditId });

    const input = {
      origin: data.origin,
      // Never taken from the caller, who could otherwise mail out links to anywhere.
      appUrl: requireEnv("CONVEX_SITE_URL"),
      shareSlug: data.shareSlug,
      findingCounts: data.findingCounts,
      capsules,
    };
    const key = requireEnv("RESEND_API_KEY");
    const from = process.env.RESEND_FROM?.trim() || "Anneal <onboarding@resend.dev>";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [to],
        subject: reportSubject(input),
        html: reportHtml(input),
        text: reportText(input),
      }),
    });
    if (!response.ok) {
      console.error("resend", response.status, (await response.text()).slice(0, 300));
      throw userError("resend", `The email could not be sent (${response.status}).`);
    }
    return { sent: true };
  },
});
