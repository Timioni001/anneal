import { Video } from "@remotion/media";
import { loadFont } from "@remotion/fonts";
import { AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { CAPTIONS, FPS, SCENES, STARTS, type Callout, type Point, type Scene, type Shot, type Take, type View } from "./timeline";

void loadFont({ family: "Outfit", url: staticFile("fonts/outfit-latin-wght-normal.woff2"), weight: "100 900" });
void loadFont({ family: "Geist", url: staticFile("fonts/geist-latin-wght-normal.woff2"), weight: "100 900" });
// From src/styles.css
const NIGHT = "10, 7, 6";
const HEAT = "#ff6a1f";
const STEEL = "#3f8fd2";
const PAPER = "#fafafa";
const ease = Easing.inOut(Easing.cubic);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Keeps the picture inside its edges. */
function camera(views: View[], t: number): View {
  let now = views[0]!;
  for (const view of views.slice(1)) {
    if (t < view.t) break;
    if (view.cut) { now = view; continue; }
    const p = interpolate(t, [view.t, view.t + 0.38], [0, 1], { ...clamp, easing: ease });
    now = { t, x: now.x + (view.x - now.x) * p, y: now.y + (view.y - now.y) * p, z: now.z + (view.z - now.z) * p };
  }
  const [w, h] = [960 / now.z, 540 / now.z];
  return { ...now, x: Math.min(1920 - w, Math.max(w, now.x)), y: Math.min(1080 - h, Math.max(h, now.y)) };
}

function pointer(take: Take, t: number): Point {
  let now = take.first;
  for (const event of take.events) {
    if (event.kind !== "move" || t < event.t) continue;
    const p = interpolate(t, [event.t, event.t + event.ms! / 1000], [0, 1], { ...clamp, easing: ease });
    now = { x: event.from!.x + (event.to!.x - event.from!.x) * p, y: event.from!.y + (event.to!.y - event.from!.y) * p };
  }
  return now;
}

const Pointer = ({ take, t, view }: { take: Take; t: number; view: View }) => {
  const place = (p: Point) => ({ left: (p.x - view.x) * view.z + 960, top: (p.y - view.y) * view.z + 540 });
  const last = take.events.filter((e) => e.kind === "click" && t >= e.t && t < e.t + 0.55).at(-1);
  const p = last ? (t - last.t) / 0.55 : 0;
  return (
    <>
      <div style={{ position: "absolute", ...place(pointer(take, t)), width: 76, height: 76, margin: -38, borderRadius: 99, background: HEAT, opacity: 0.16 }} />
      {last && <div style={{ position: "absolute", ...place({ x: last.x!, y: last.y! }), width: 100, height: 100, margin: -50, borderRadius: 99, border: `4px solid ${HEAT}`, transform: `scale(${0.3 + 0.8 * p})`, opacity: 1 - p }} />}
      <svg viewBox="0 0 24 24" width={44} height={44} style={{ position: "absolute", ...place(pointer(take, t)), marginLeft: -8, marginTop: -5, filter: "drop-shadow(0 2px 4px rgb(0 0 0 / .35))" }}>
        <path d="M4.5 2.8v16.4l4.4-4 2.7 6.1 3-1.3-2.7-6h6z" fill="#09090b" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </>
  );
};

const Tag = ({ item, t }: { item: Callout; t: number }) => {
  const show = Math.min(interpolate(t, [item.from, item.from + 0.25], [0, 1], { ...clamp, easing: ease }), item.place === "link" ? 1 : interpolate(t, [item.to - 0.2, item.to], [1, 0], clamp));
  if (show === 0) return null;
  const colour = item.tone === "heat" ? HEAT : item.tone === "steel" ? STEEL : PAPER;
  const link = item.place === "link";
  return (
    <div style={{ position: "absolute", display: "flex", alignItems: "center", gap: 16, opacity: show, transform: `translateY(${(1 - show) * 14}px)${link ? " translateX(-50%)" : ""}`,
      ...(link ? { left: 960, bottom: 190, fontSize: 60 } : { top: 44, [item.place ?? "right"]: 48, fontSize: 40 }),
      fontFamily: "Outfit", fontWeight: 600, letterSpacing: "-0.01em", color: "#fdf8f5", background: `rgba(${NIGHT}, .92)`, borderRadius: 99, padding: link ? "20px 44px 24px" : "14px 32px 17px", whiteSpace: "nowrap" }}>
      <span style={{ width: 16, height: 16, borderRadius: 99, background: link ? HEAT : colour }} />
      {item.text}
    </div>
  );
};

const Footage = ({ shot, view }: { shot: Shot; view: View }) => (
  <AbsoluteFill style={{ overflow: "hidden", background: PAPER }}>
    <Video src={staticFile(`raw/${shot.take.clip}.mp4`)} trimBefore={Math.round((shot.take.offset + shot.from) * FPS)} muted
      style={{ position: "absolute", left: 0, top: 0, width: 3840, height: 2160, maxWidth: "none", transformOrigin: "0 0", transform: `translate(${960 - view.x * view.z}px, ${540 - view.y * view.z}px) scale(${view.z / 2})` }} />
  </AbsoluteFill>
);

const SceneView = ({ scene }: { scene: Scene }) => {
  const t = useCurrentFrame() / FPS;
  const view = camera(scene.views, t);
  const shot = scene.shots.filter((s) => t >= Math.round(s.at * FPS) / FPS - 0.001).at(-1)!;
  return (
    <AbsoluteFill>
      {scene.shots.map((s, i) => {
        const from = Math.round(s.at * FPS);
        const to = Math.round((scene.shots[i + 1]?.at ?? scene.length + 0.1) * FPS);
        return <Sequence key={i} from={from} durationInFrames={to - from} layout="none"><Footage shot={s} view={view} /></Sequence>;
      })}
      {shot.pointer !== false && <Pointer take={shot.take} t={t - shot.at + shot.from} view={view} />}
      {scene.callouts?.map((item, i) => <Tag key={i} item={item} t={t} />)}
    </AbsoluteFill>
  );
};

export const Demo = () => {
  const t = useCurrentFrame() / FPS;
  const caption = CAPTIONS.find((c) => t >= c.from && t < c.to);
  const top = caption && SCENES.find((s) => s.id === caption.scene)!.captionsOnTop;
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      {SCENES.map((scene, i) => (
        <Sequence key={scene.id} from={Math.round(STARTS[i]! * FPS)} durationInFrames={Math.round(scene.length * FPS)} name={scene.id}><SceneView scene={scene} /></Sequence>
      ))}
      {caption && (
        <div style={{ position: "absolute", left: 0, right: 0, [top ? "top" : "bottom"]: 44, textAlign: "center" }}>
          <div style={{ display: "inline-block", background: `rgba(${NIGHT}, .84)`, color: "#fdf8f5", borderRadius: 18, padding: "12px 30px 15px", fontFamily: "Geist", fontWeight: 500, fontSize: 40, lineHeight: 1.3 }}>
            {caption.lines.map((line) => <div key={line}>{line}</div>)}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
