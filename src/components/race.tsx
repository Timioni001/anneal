import { Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Frame } from "@shared/evolve";
import { seconds } from "@/lib/evolve";
import { Button, cx, Skeleton } from "./ui";

function useFilm(url: string): Frame[] | null | "failed" {
  const [film, setFilm] = useState<Frame[] | null | "failed">(null);
  useEffect(() => {
    let current = true;
    fetch(url)
      .then((response) => response.json() as Promise<Frame[]>)
      .then(
        (frames) => current && setFilm(frames),
        () => current && setFilm("failed"),
      );
    return () => void (current = false);
  }, [url]);
  return film;
}

function Lane({ name, frames, now, content }: { name: string; frames: Frame[]; now: number; content: number }) {
  const frame = frames.findLast((one) => one.at <= now);
  const there = now >= content;
  return (
    <figure className="min-w-0">
      <div className="aspect-[412/823] overflow-hidden rounded-md border border-line bg-white">
        {frame && (
          <img src={`data:image/jpeg;base64,${frame.jpeg}`} alt="" className="size-full object-cover object-top" />
        )}
      </div>
      <figcaption className="mt-3">
        <span className="block font-medium">{name}</span>
        <span className={cx("font-mono text-xl tabular-nums", there ? "text-steel" : "text-high")}>
          {seconds(Math.min(now, content))}
        </span>
        <span className="block text-sm text-ink-2">{there ? "Main content is there" : "Loading"}</span>
      </figcaption>
    </figure>
  );
}

/** Plays both recorded first loads side by side, in real time. */
export function Race({
  beforeUrl,
  afterUrl,
  before,
  after,
}: {
  beforeUrl: string;
  afterUrl: string;
  before: number;
  after: number;
}) {
  const [old, winner] = [useFilm(beforeUrl), useFilm(afterUrl)];
  const end = Math.max(before, after) + 400;
  const [now, setNow] = useState(end);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const play = () => {
    cancelAnimationFrame(frame.current);
    const began = performance.now();
    const tick = () => {
      const passed = Math.min(end, performance.now() - began);
      setNow(passed);
      if (passed < end) frame.current = requestAnimationFrame(tick);
    };
    tick();
  };
  if (old === "failed" || winner === "failed")
    return <p className="text-ink-2">The recordings could not be loaded. Reload the page to try again.</p>;
  if (!old || !winner) return <Skeleton className="h-96" />;
  return (
    <div>
      <div className="grid max-w-xl grid-cols-2 gap-4 sm:gap-8">
        <Lane name="Original" frames={old} now={now} content={before} />
        <Lane name="Winner" frames={winner} now={now} content={after} />
      </div>
      <Button className="mt-5" onClick={play}>
        {now >= end ? <Play aria-hidden className="size-4" /> : <RotateCcw aria-hidden className="size-4" />}
        {now >= end ? "Play the race" : "Start over"}
      </Button>
    </div>
  );
}
