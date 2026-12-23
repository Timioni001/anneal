/** The whole edit. Times are in seconds. The renderer, the subtitles and the sound mix all read this. */
import scenesJson from "../scenes.json";
import timing from "../build/timing.json";
import c01 from "../raw/c01.json";
import c02a from "../raw/c02a.json";
import c02b from "../raw/c02b.json";
import c03a from "../raw/c03a.json";
import c03b from "../raw/c03b.json";
import c04 from "../raw/c04.json";
import c05a from "../raw/c05a.json";
import c05b from "../raw/c05b.json";
import c08 from "../raw/c08.json";
import c09 from "../raw/c09.json";
import c10a from "../raw/c10a.json";
import c10b from "../raw/c10b.json";
import c11a from "../raw/c11a.json";
import c11b from "../raw/c11b.json";
import c12 from "../raw/c12.json";

export const FPS = 30;
export const LEAD = 0.4;

export interface Point { x: number; y: number }
export interface Event { kind: string; t: number; ms?: number; from?: Point; to?: Point; x?: number; y?: number; name?: string }
export interface Take { clip: string; offset: number; first: Point; events: Event[] }
/** From `at` in the scene, shows the take from its own second `from`. */
export interface Shot { take: Take; at: number; from: number; pointer?: false }
/** Centre and zoom of the picture, reached 350 ms after `t`. `cut` jumps, for the start of a shot. */
export interface View { t: number; x: number; y: number; z: number; cut?: true }
export interface Callout { from: number; to: number; text: string; tone?: "steel" | "heat"; place?: "left" | "right" | "link" }
export interface Scene { id: string; length: number; shots: Shot[]; views: View[]; callouts?: Callout[]; captionsOnTop?: true }

type Words = { text: string; start: number; end: number }[];
/** Extra silence in the voice before a word, so a result can be read. */
const PAUSES: Record<string, { word: number; seconds: number }> = { s11: { word: 17, seconds: 1.7 } };
const spoken = (id: string): Words => (timing as Record<string, { words: Words }>)[id]!.words;
export const words = (id: string): Words => {
  const pause = PAUSES[id];
  return spoken(id).map((w, i) => (pause && i >= pause.word ? { ...w, start: w.start + pause.seconds, end: w.end + pause.seconds } : w));
};
/** The parts of a voice file and when each starts in its scene. */
export function voiceParts(id: string): { id: string; from: number; to: number; at: number }[] {
  const pause = PAUSES[id];
  const end = voiceLength(id);
  if (!pause) return [{ id, from: 0, to: end, at: LEAD }];
  const cut = (spoken(id)[pause.word - 1]!.end + spoken(id)[pause.word]!.start) / 2;
  return [{ id, from: 0, to: cut, at: LEAD }, { id, from: cut, to: end, at: LEAD + cut + pause.seconds }];
}
export const voiceLength = (id: string): number => (timing as Record<string, { length: number }>)[id]!.length;
const said = (id: string, word: string, nth = 0): number =>
  LEAD + words(id).filter((w) => w.text.replace(/[^\w']/g, "").toLowerCase() === word)[nth]!.start;
const mark = (take: Take, name: string): number => take.events.find((e) => e.name === name)!.t;
const click = (take: Take, nth = 0): number => take.events.filter((e) => e.kind === "click")[nth]!.t;
const takes = { c01, c02a, c02b, c03a, c03b, c04, c05a, c05b, c08, c09, c10a, c10b, c11a, c11b, c12 } as unknown as Record<string, Take>;
const T = (name: string): Take => takes[name]!;

const full = { x: 960, y: 540, z: 1 };
const page = { x: 960, y: 480, z: 1.18 };

const paste = said("s05", "they") - 0.15;
const opened = 1.3;
const verified = 5.3;
const edited = 10.6;
const rerun = click(T("c10a")) + 0.45;
const hundred = said("s10", "fourteen");
const fails = said("s11", "fails") + 0.1;
const fixedShop = said("s11", "on", 1) - 0.1;
const passes = said("s11", "passes") + 0.1;

export const SCENES: Scene[] = [
  {
    id: "s01", length: 8.1,
    shots: [{ take: T("c01"), at: 0, from: 0 }],
    views: [{ t: 0, ...page, cut: true }, { t: click(T("c01")) + 0.15, x: 800, y: 560, z: 1.45 }],
  },
  {
    id: "s02", length: 10.6,
    shots: [{ take: T("c02a"), at: 0, from: 0 }, { take: T("c02b"), at: said("s02", "and") - 0.1, from: 0 }],
    views: [{ t: 0, ...full, cut: true }, { t: said("s02", "and") - 0.1, ...page, cut: true }, { t: said("s02", "screenshot") - 1.2, x: 960, y: 500, z: 1.5 }],
    callouts: [{ from: 0.4, to: said("s02", "and") - 0.3, text: "An invented test shop", place: "right" }],
  },
  {
    id: "s03", length: 13.9,
    shots: [{ take: T("c03a"), at: 0, from: 0 }, { take: T("c03b"), at: mark(T("c03a"), "start") + 0.45, from: 0 }],
    views: [
      { t: 0, ...full, cut: true }, { t: click(T("c03a")) - 0.1, x: 1240, y: 560, z: 1.65 },
      { t: mark(T("c03a"), "start") + 0.45, ...page, cut: true }, { t: mark(T("c03a"), "start") + 1.8, x: 960, y: 400, z: 1.4 },
    ],
  },
  {
    id: "s04", length: 16.8,
    shots: [{ take: T("c04"), at: 0, from: 0 }],
    views: [{ t: 0, ...page, cut: true }, { t: said("s04", "shop's") - 0.6, x: 800, y: 725, z: 1.6 }],
  },
  {
    id: "s05", length: paste + verified - opened,
    shots: [{ take: T("c05a"), at: 0, from: 0 }, { take: T("c05b"), at: paste, from: opened }],
    views: [{ t: 0, ...page, cut: true }, { t: click(T("c05a")) + 0.2, x: 800, y: 600, z: 1.7 }, { t: paste, x: 960, y: 440, z: 1.25, cut: true }],
    callouts: [{ from: said("s05", "sealed"), to: paste - 0.2, text: "One signed file per finding", place: "right", tone: "steel" }],
  },
  {
    id: "s06", length: edited - verified,
    shots: [{ take: T("c05b"), at: 0, from: verified }],
    views: [{ t: 0, x: 960, y: 440, z: 1.25, cut: true }, { t: 0.05, x: 960, y: 560, z: 1.75 }],
    callouts: [{ from: 1.9, to: edited - verified - 0.1, text: "Post-quantum signature: ML-DSA-65", place: "right", tone: "steel" }],
  },
  {
    id: "s07", length: 8.4,
    shots: [{ take: T("c05b"), at: 0, from: edited }],
    views: [{ t: 0, x: 960, y: 560, z: 1.75, cut: true }, { t: 0.1, x: 960, y: 460, z: 1.75 }],
    callouts: [{ from: mark(T("c05b"), "change") - edited, to: 8, text: "“secret” changed to “public”", place: "right", tone: "heat" }],
  },
  {
    id: "s08", length: 8.5,
    shots: [{ take: T("c08"), at: 0, from: 0 }],
    views: [{ t: 0, x: 960, y: 460, z: 1.6, cut: true }, { t: said("s08", "see") - 0.4, x: 1180, y: 460, z: 1.7 }, { t: said("s08", "comes") - 0.2, x: 900, y: 460, z: 1.6 }],
  },
  {
    id: "s09", length: 9.1,
    shots: [{ take: T("c09"), at: 0, from: 0 }],
    views: [{ t: 0, ...page, cut: true }, { t: click(T("c09")) + 0.3, x: 800, y: 570, z: 1.65 }],
  },
  {
    id: "s10", length: hundred + 5,
    shots: [{ take: T("c10a"), at: 0, from: 0 }, { take: T("c10b"), at: rerun, from: mark(T("c10b"), "done") - (hundred - rerun) }],
    views: [{ t: 0, ...page, cut: true }, { t: rerun, x: 960, y: 420, z: 1.3, cut: true }, { t: said("s10", "hundred") + 0.8, x: 1400, y: 400, z: 1.55 }],
  },
  {
    id: "s11", length: passes + 3,
    shots: [
      { take: T("c11a"), at: 0, from: 0, pointer: false },
      { take: T("c11a"), at: mark(T("c11a"), "enter") + 0.5, from: mark(T("c11a"), "done") - (fails - mark(T("c11a"), "enter") - 0.5), pointer: false },
      { take: T("c11b"), at: fixedShop, from: mark(T("c11b"), "done") - (passes - fixedShop), pointer: false },
    ],
    views: [
      { t: 0, x: 700, y: 400, z: 1.35, cut: true },
      { t: fixedShop, x: 700, y: 400, z: 1.35, cut: true },
    ],
    callouts: [
      { from: 0.5, to: fixedShop - 0.1, text: "Broken shop", place: "right", tone: "heat" },
      { from: fixedShop + 0.1, to: passes + 2.9, text: "Fixed shop", place: "right", tone: "steel" },
    ],
  },
  {
    id: "s12", length: 7,
    shots: [{ take: T("c12"), at: 0, from: 0 }],
    views: [{ t: 0, ...full, cut: true }],
    callouts: [{ from: 0.5, to: 7, text: "rapid-firefly-283.convex.site", place: "link" }],
  },
];

let clock = 0;
export const STARTS = SCENES.map((scene) => { const at = clock; clock += Math.round(scene.length * FPS) / FPS; return at; });
export const TOTAL = Math.round(clock * FPS);

export interface Caption { from: number; to: number; lines: string[]; scene: string }
const WIDTH = 42;
function wrap(text: string): string[] {
  if (text.length <= WIDTH) return [text];
  const all = text.split(" ");
  const options = all.map((_, i) => [all.slice(0, i).join(" "), all.slice(i).join(" ")]).filter(([a, b]) => a && a.length <= WIDTH && b!.length <= WIDTH) as [string, string][];
  const cost = ([a, b]: [string, string]) => Math.abs(a.length - b.length) - (/[,.]$/.test(a) ? 14 : 0);
  options.sort((a, b) => cost(a) - cost(b));
  return options[0] ?? [text, ""].filter(Boolean).concat("TOO LONG");
}
/** One caption per sentence, split at a comma or in the middle when it is too long for two lines. */
export const CAPTIONS: Caption[] = SCENES.flatMap((scene, index) => {
  const groups: Words[] = [];
  let now: Words = [];
  for (const word of words(scene.id)) { now.push(word); if (/[.?!]$/.test(word.text)) { groups.push(now); now = []; } }
  if (now.length) groups.push(now);
  const split = (group: Words): Words[] => {
    const text = group.map((w) => w.text).join(" ");
    if (!wrap(text).includes("TOO LONG")) return [group];
    const middle = text.length / 2; let length = 0;
    const cuts = group.slice(0, -1).map((w, i) => { length += w.text.length + 1; return { i: i + 1, cost: Math.abs(length - middle) - (/,$/.test(w.text) ? 25 : 0) }; });
    const at = cuts.sort((a, b) => a.cost - b.cost)[0]!.i;
    return [...split(group.slice(0, at)), ...split(group.slice(at))];
  };
  const parts = groups.flatMap(split);
  return parts.map((part, i) => {
    const from = STARTS[index]! + LEAD + part[0]!.start - 0.05;
    const next = parts[i + 1];
    const end = STARTS[index]! + LEAD + part.at(-1)!.end + 0.35;
    return { scene: scene.id, from, to: next ? Math.min(end + 0.3, STARTS[index]! + LEAD + next[0]!.start - 0.05) : Math.min(end, STARTS[index]! + scene.length), lines: wrap(part.map((w) => w.text).join(" ")) };
  });
});
export const TEXTS = Object.fromEntries((scenesJson as { id: string; text: string }[]).map((s) => [s.id, s.text]));
