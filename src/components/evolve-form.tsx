import { useMutation } from "convex/react";
import { ArrowRight, Store } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { api } from "@convex/_generated/api";
import { checkRepoPlace } from "@shared/urlSafety";
import { clientId, errorMessage } from "@/lib/client";
import { Button, Field } from "./ui";

export function EvolveForm() {
  const [, navigate] = useLocation();
  const startRun = useMutation(api.evolution.startRun);
  const [repo, setRepo] = useState("");
  const [errors, setErrors] = useState<{ repo?: string; form?: string }>({});
  const [busy, setBusy] = useState<"repo" | "example" | null>(null);

  async function begin(kind: "repo" | "example") {
    setBusy(kind);
    setErrors({});
    try {
      const { shareSlug } = await startRun({ clientId: clientId(), ...(kind === "repo" ? { repo } : {}) });
      navigate(`/e/${shareSlug}`);
    } catch (error) {
      setErrors({ form: errorMessage(error) });
      setBusy(null);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const place = checkRepoPlace(repo);
    if (place.ok) return void begin("repo");
    setErrors({ repo: place.reason });
    event.currentTarget.querySelector("input")?.focus();
  }

  return (
    <form onSubmit={submit} noValidate className="w-full rounded-lg bg-card p-4 text-ink shadow-2 sm:p-5">
      <Field
        label="Your public GitHub repo"
        name="repo"
        type="url"
        inputMode="url"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="github.com/you/your-app"
        value={repo}
        onChange={(event) => {
          setRepo(event.target.value);
          setErrors({});
        }}
        error={errors.repo}
        hint="Anneal works on copies and never pushes to your repo."
      />
      <Button
        type="submit"
        variant="primary"
        busy={busy === "repo"}
        disabled={busy !== null}
        className="mt-4 h-12 w-full"
      >
        {busy === "repo" ? "Starting" : "Make it faster"}
        {busy !== "repo" && <ArrowRight aria-hidden className="size-4" />}
      </Button>
      <Button
        busy={busy === "example"}
        disabled={busy !== null}
        className="mt-2 h-12 w-full"
        onClick={() => void begin("example")}
      >
        {busy !== "example" && <Store aria-hidden className="size-4" />}
        Try it on an example shop
      </Button>
      {errors.form && (
        <p role="alert" className="mt-3 px-1 text-sm text-critical">
          {errors.form}
        </p>
      )}
    </form>
  );
}
