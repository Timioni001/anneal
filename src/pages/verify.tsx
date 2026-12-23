import { useQuery } from "convex/react";
import { BadgeCheck, ShieldAlert, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearch } from "wouter";
import { api } from "@convex/_generated/api";
import { Button, Card, cx } from "@/components/ui";
import { longDate } from "@/lib/format";
import { useTitle } from "@/lib/use-title";
import { CATEGORY_NAMES } from "../../shared/proofCapsule";
import { type SealedCapsule, verifySeal } from "../../shared/seal";

type Checked =
  | { kind: "idle" }
  | { kind: "bad_json"; message: string }
  | { kind: "verified"; sealed: SealedCapsule; byAnneal: boolean | null }
  | { kind: "failed"; sealed: SealedCapsule; reason: string };

function parseCapsule(text: string): SealedCapsule | null {
  try {
    const value = JSON.parse(text) as Partial<SealedCapsule>;
    if (!value.capsule || !value.signature || !value.publicKey || !value.digest || !value.alg) return null;
    return value as SealedCapsule;
  } catch {
    return null;
  }
}

function Verdict({ checked }: { checked: Checked }) {
  if (checked.kind === "idle") return null;
  if (checked.kind === "bad_json")
    return (
      <Card className="flex items-start gap-3 border-rose-500/40 bg-rose-500/5">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-rose-400" />
        <p className="text-ink-2">That is not a capsule. {checked.message}</p>
      </Card>
    );
  const ok = checked.kind === "verified";
  const capsule = checked.sealed.capsule;
  return (
    <div className="flex flex-col gap-4">
      <Card
        className={cx(
          "flex items-start gap-3 border-l-4",
          ok ? "border-steel bg-add" : "border-critical bg-del",
        )}
      >
        {ok ? (
          <ShieldCheck className="mt-0.5 size-6 shrink-0 text-steel" />
        ) : (
          <ShieldAlert className="mt-0.5 size-6 shrink-0 text-critical" />
        )}
        <div className="flex flex-col gap-1">
          <p className={cx("font-medium", ok ? "text-steel" : "text-critical")}>
            {ok ? "Verified. This capsule is genuine and unchanged." : "This capsule did not verify."}
          </p>
          {ok ? (
            <p className="text-sm text-ink-2">
              {checked.byAnneal === true ? (
                <span className="inline-flex items-center gap-1 text-steel">
                  <BadgeCheck className="size-4" /> Signed by this Anneal deployment.
                </span>
              ) : checked.byAnneal === false ? (
                "The signature is valid, but the key is not this deployment's published key."
              ) : (
                "The signature is valid against the key inside the capsule."
              )}
            </p>
          ) : (
            <p className="text-sm text-ink-2">{checked.reason}</p>
          )}
        </div>
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-wide text-ink-3">Finding</span>
          <p className="text-heading text-ink">{CATEGORY_NAMES[capsule.category]}</p>
          <p className="text-ink-2">{capsule.finding.summary}</p>
        </div>
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-3">Target</dt>
            <dd className="break-all font-mono text-ink-2">{capsule.target.origin}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Sealed</dt>
            <dd className="text-ink-2">{longDate(capsule.issuedAt)}</dd>
          </div>
          {capsule.finding.maskedMarker ? (
            <div>
              <dt className="text-ink-3">Proof reached ({capsule.finding.markerField})</dt>
              <dd className="font-mono text-ink-2">{capsule.finding.maskedMarker}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-ink-3">Seal</dt>
            <dd className="text-ink-2">{checked.sealed.alg}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2">
          <span className="text-xs uppercase tracking-wide text-ink-3">How the break-in went</span>
          <ol className="flex flex-col gap-2">
            {capsule.replay.map((step, index) => (
              <li key={index} className="flex gap-3 text-sm">
                <span className="font-mono text-ink-3">{index + 1}</span>
                <span className="text-ink-2">
                  <span className="text-ink">{step.act}</span>
                  {step.method && step.url ? (
                    <span className="ml-1 break-all font-mono text-ink-3">
                      {step.method} {step.url}
                    </span>
                  ) : null}
                  {step.note ? <span className="block text-ink-2">{step.note}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <p className="break-all font-mono text-xs text-ink-3">digest {checked.sealed.digest}</p>
      </Card>
    </div>
  );
}

export default function Verify() {
  useTitle("Verify a proof");
  const search = useSearch();
  const digest = new URLSearchParams(search).get("d") ?? "";
  const fetched = useQuery(api.capsules.byDigest, digest ? { digest } : "skip");
  const published = useQuery(api.capsules.publishedKey, {});
  const [text, setText] = useState("");

  const loaded = fetched?.sealed;
  const sealed: SealedCapsule | null = useMemo(
    () => (text.trim() ? parseCapsule(text) : (loaded ?? null)),
    [text, loaded],
  );

  const checked: Checked = useMemo(() => {
    if (text.trim() && !sealed) return { kind: "bad_json", message: "It must be the JSON Anneal gave you." };
    if (!sealed) return { kind: "idle" };
    const result = verifySeal(sealed as SealedCapsule);
    if (!result.ok) return { kind: "failed", sealed, reason: result.reason };
    const byAnneal = published ? published.publicKey.toLowerCase() === sealed.publicKey.toLowerCase() : null;
    return { kind: "verified", sealed, byAnneal };
  }, [sealed, text, published]);

  return (
    <main className="shell mx-auto flex w-full max-w-3xl flex-col gap-6 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-title text-ink">Verify a proof</h1>
        <p className="max-w-prose text-ink-2">
          Every confirmed break-in Anneal reports comes as a sealed capsule. Paste one below, or open its link, to
          check for yourself that Anneal issued it and that not one byte has changed. This runs in your browser. It
          needs no account and does not re-run the attack.
        </p>
      </header>

      <label className="flex flex-col gap-2">
        <span className="text-sm text-ink-2">Capsule</span>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={digest ? "Loaded from the link. Paste a capsule here to check a different one." : '{ "capsule": … }'}
          className="h-40 w-full resize-y rounded-xl border border-line bg-bg-2 p-3 font-mono text-xs text-ink-2 outline-none focus:border-ink-3"
          spellCheck={false}
        />
        {text ? (
          <div>
            <Button variant="ghost" onClick={() => setText("")}>
              Clear
            </Button>
          </div>
        ) : null}
      </label>

      {digest && fetched === undefined && !text ? <p className="text-ink-3">Loading the capsule…</p> : null}
      {digest && fetched === null && !text ? <p className="text-ink-3">No capsule has that id.</p> : null}
      <Verdict checked={checked} />
    </main>
  );
}
