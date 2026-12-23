import { useMutation } from "convex/react";
import { ArrowRight } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { api } from "@convex/_generated/api";
import type { AuditMode } from "@shared/types";
import { checkRepoUrl, checkUrl } from "@shared/urlSafety";
import { clientId, errorMessage } from "@/lib/client";
import { Button, Field, Segmented } from "./ui";

const DRAFT = "anneal-draft";
interface Draft {
  mode: AuditMode;
  url: string;
  repo: string;
}
function readDraft(): Draft {
  try {
    return {
      mode: "watch",
      url: "",
      repo: "",
      ...(JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}") as Partial<Draft>),
    };
  } catch {
    return { mode: "watch", url: "", repo: "" };
  }
}

export function AuditForm() {
  const [, navigate] = useLocation();
  const createSite = useMutation(api.sites.createSite);
  const startAudit = useMutation(api.audits.startAudit);
  const [draft, setDraft] = useState(readDraft);
  const [errors, setErrors] = useState<{ url?: string; repo?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const { mode, url, repo } = draft;

  // What you typed survives a reload.
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify(draft));
    } catch {
      // Storage is blocked.
    }
  }, [draft]);

  const change = (part: Partial<Draft>) => {
    setDraft((now) => ({ ...now, ...part }));
    setErrors({});
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const site = checkUrl(url);
    const source = mode === "heal" ? checkRepoUrl(repo) : null;
    if (!site.ok || (source && !source.ok)) {
      setErrors({ ...(site.ok ? {} : { url: site.reason }), ...(source && !source.ok ? { repo: source.reason } : {}) });
      form.querySelector<HTMLInputElement>(site.ok ? "[name=repo]" : "[name=url]")?.focus();
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const siteId = await createSite({ url, clientId: clientId(), ...(source ? { repoUrl: repo } : {}) });
      const { shareSlug } = await startAudit({ siteId, mode, clientId: clientId() });
      sessionStorage.removeItem(DRAFT);
      navigate(`/a/${shareSlug}`);
    } catch (error) {
      setErrors({ form: errorMessage(error) });
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="w-full rounded-lg bg-card p-4 text-ink shadow-2 sm:p-5"
    >
      <Segmented
        label="Kind of audit"
        value={mode}
        onChange={(value) => change({ mode: value })}
        className="w-full"
        options={[
          { value: "watch", label: "Watch" },
          { value: "heal", label: "Heal" },
        ]}
      />
      <p className="mt-3 min-h-10 px-1 text-sm text-ink-2">
        {mode === "watch"
          ? "Opens your pages in a real browser and reports what breaks. The security check runs too once you prove the site is yours."
          : "Does the same, then writes fixes and tests them on a copy of your repo."}
      </p>
      <Field
        className="mt-3"
        label="Your site"
        name="url"
        type="url"
        inputMode="url"
        autoComplete="url"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="yoursite.com"
        value={url}
        onChange={(event) => change({ url: event.target.value })}
        error={errors.url}
      />
      {mode === "heal" && (
        <Field
          className="mt-4"
          label="Its public GitHub repo"
          name="repo"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="github.com/you/your-site"
          value={repo}
          onChange={(event) => change({ repo: event.target.value })}
          error={errors.repo}
          hint="Anneal clones it into a sandbox and never pushes to it."
        />
      )}
      <Button type="submit" variant="primary" busy={busy} className="mt-4 h-12 w-full">
        {busy ? "Starting" : mode === "watch" ? "Start Watch audit" : "Start Heal audit"}
        {!busy && <ArrowRight aria-hidden className="size-4" />}
      </Button>
      {errors.form && (
        <p role="alert" className="mt-3 px-1 text-sm text-critical">
          {errors.form}
        </p>
      )}
    </form>
  );
}
