"use node";
import { v } from "convex/values";
import { userError } from "../access";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { requireEnv } from "./errors";

const ELEVEN = "https://api.elevenlabs.io/v1";

/**
 * Speaks the audit's security briefing with ElevenLabs and stores the audio for the owner to play.
 * Only the browser that owns the site may ask, and the words are counts and category names only,
 * so nothing secret is ever voiced. Needs ELEVENLABS_API_KEY in the deployment's environment.
 */
export const generate = action({
  args: { auditId: v.id("audits"), clientId: v.string() },
  returns: v.null(),
  handler: async (ctx, { auditId, clientId }) => {
    if (!(await ctx.runQuery(internal.sponsors.ownsAudit, { auditId, clientId }))) {
      throw userError("not_yours", "Only the browser that added this site can do that.");
    }
    const data = await ctx.runQuery(internal.sponsors.briefing, { auditId });
    if (!data) throw userError("gone", "That audit is gone.");

    const key = requireEnv("ELEVENLABS_API_KEY");
    const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || "JBFqnCBsd6RMkjVDRZzb";
    const model = process.env.ELEVENLABS_MODEL?.trim() || "eleven_turbo_v2_5";
    const response = await fetch(`${ELEVEN}/text-to-speech/${voiceId}`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text: data.script, model_id: model }),
    });
    if (!response.ok) {
      throw userError("elevenlabs", `ElevenLabs could not make the briefing (${response.status}).`);
    }
    const audio = await response.blob();
    const storageId = await ctx.storage.store(audio);
    await ctx.runMutation(internal.sponsors.saveVoice, { auditId, storageId, script: data.script });
    return null;
  },
});
