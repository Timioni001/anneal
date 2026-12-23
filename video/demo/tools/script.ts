/** Writes script.md from the timeline: npx tsx tools/script.ts */
import { writeFileSync } from "node:fs";
import { SCENES, STARTS, TEXTS, TOTAL, FPS } from "../src/timeline";
const SHOWN: Record<string, string> = {
  s01: "A finished audit of the test shop: 5 problems, score 14. The Proofs tab opens on four sealed findings.",
  s02: "The test shop, where adding a coffee works. Then Anneal's page: \"Hand over proof, not a screenshot\".",
  s03: "The shop's address is typed and the audit starts. The pages turn from waiting to opened, live.",
  s04: "The result. The pointer reaches each finding as it is named.",
  s05: "The first proof is downloaded. The verifier opens, empty, and the file is pasted in.",
  s06: "\"Verified. Anneal issued this and nothing changed.\" Hold on the payoff.",
  s07: "\"secret\" is changed to \"public\" inside the file. The verdict turns red as soon as it changes.",
  s08: "The finding's page: how to see it, what to do, and its test, which is downloaded.",
  s09: "The Buttons tab: \"Apply discount\" does nothing, the other three work.",
  s10: "Run it again. The wait is cut. The audit finishes on camera: 100, 5 fixed.",
  s11: "A terminal runs the downloaded test: failed on the broken shop, passed on the fixed one.",
  s12: "The finished result, with the live address.",
};
const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const rows = SCENES.map((s, i) => `| ${time(STARTS[i]!)} to ${time(STARTS[i]! + s.length)} | ${TEXTS[s.id]} | ${SHOWN[s.id]} |`);
writeFileSync("script.md", `# Script\n\nLength ${time(TOTAL / FPS)}. The voice starts 0.4 s into each scene.\n\n| Time | Voiceover | On screen |\n| --- | --- | --- |\n${rows.join("\n")}\n`);
