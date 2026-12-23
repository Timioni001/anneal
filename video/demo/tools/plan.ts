/** Writes demo.srt and build/plan.json from the timeline: npx tsx tools/plan.ts */
import { writeFileSync } from "node:fs";
import { CAPTIONS, SCENES, STARTS, TOTAL, FPS, voiceParts } from "../src/timeline";
const stamp = (s: number) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", ",");
writeFileSync("demo.srt", CAPTIONS.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.lines.join("\n")}\n`).join("\n"));
writeFileSync("build/plan.json", JSON.stringify({ total: TOTAL / FPS, voice: SCENES.flatMap((s, i) => voiceParts(s.id).map((v) => ({ ...v, at: v.at + STARTS[i]! }))), scenes: SCENES.map((s, i) => ({ id: s.id, start: STARTS[i], length: s.length })) }, null, 1));
console.log((TOTAL / FPS).toFixed(2), "s", SCENES.map((s, i) => `${s.id}@${STARTS[i]!.toFixed(1)}+${s.length.toFixed(1)}`).join(" "));
const long = CAPTIONS.filter((c) => c.lines.length > 2 || c.lines.some((l) => l.length > 42)); if (long.length) throw new Error(JSON.stringify(long));
