import { useMutation } from "convex/react";
import { ShieldCheck } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { clientId, errorMessage } from "@/lib/client";
import type { PublicSite } from "./site-card";
import { Button, Card, CopyButton, Field, PlainCode, Segmented } from "./ui";

function Setting({ title, about, children }: { title: string; about: ReactNode; children: ReactNode }) {
  return (
    <Card className="grid gap-5 lg:grid-cols-[1fr_1.4fr] lg:gap-10">
      <div>
        <h2 className="text-heading">{title}</h2>
        <p className="mt-2 text-ink-2">{about}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </Card>
  );
}

function Recheck({ site }: { site: PublicSite }) {
  const setRecheck = useMutation(api.sites.setRecheck).withOptimisticUpdate((store, args) => {
    const query = { siteId: site._id, clientId: clientId() };
    const now = store.getQuery(api.sites.getSite, query);
    if (now) store.setQuery(api.sites.getSite, query, { ...now, recheckSchedule: args.schedule });
  });
  return (
    <Segmented
      label="Re-check schedule"
      value={site.recheckSchedule}
      options={[
        { value: "off", label: "Off" },
        { value: "daily", label: "Every day" },
      ]}
      onChange={(schedule) => {
        setRecheck({ siteId: site._id, schedule, clientId: clientId() }).catch((error: unknown) =>
          toast.error(errorMessage(error)),
        );
      }}
    />
  );
}

function Ownership({ site }: { site: PublicSite }) {
  const request = useMutation(api.sites.requestVerification);
  const check = useMutation(api.sites.checkVerification);
  const [proof, setProof] = useState<{ metaTag: string; fileUrl: string; fileContents: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    work()
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setBusy(false));
  };
  if (site.ownerVerified) {
    return (
      <p className="flex items-center gap-2 font-medium text-steel">
        <ShieldCheck aria-hidden className="size-5" /> You own this site
      </p>
    );
  }
  if (!proof) {
    return (
      <Button
        busy={busy}
        onClick={() => run(async () => setProof(await request({ siteId: site._id, clientId: clientId() })))}
      >
        Show me how
      </Button>
    );
  }
  const checking = site.verificationStatus === "checking";
  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-2 text-base">Add this tag to your home page's head</h3>
        <PlainCode label="Meta tag" text={proof.metaTag} />
        <CopyButton className="mt-3" text={proof.metaTag} label="Copy tag" />
      </div>
      <div>
        <h3 className="mb-2 text-base">Or put this text in a file</h3>
        <p className="mb-2 font-mono text-[0.8125rem] break-all text-ink-2">{proof.fileUrl}</p>
        <PlainCode label="File contents" text={proof.fileContents} />
        <CopyButton className="mt-3" text={proof.fileContents} label="Copy text" />
      </div>
      <Button
        variant="primary"
        busy={busy || checking}
        onClick={() => run(() => check({ siteId: site._id, clientId: clientId() }))}
      >
        {checking ? "Checking" : "Check it now"}
      </Button>
      {site.verificationStatus === "failed" && site.verificationMessage && (
        <p role="alert" className="text-sm text-critical">
          {site.verificationMessage}
        </p>
      )}
    </div>
  );
}

function Repo({ site }: { site: PublicSite }) {
  const createSite = useMutation(api.sites.createSite);
  const [repo, setRepo] = useState(site.repoUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!repo.trim()) return setError("Enter the address of a public GitHub repo.");
    setBusy(true);
    setError(null);
    try {
      await createSite({ url: site.url, repoUrl: repo, clientId: clientId() });
      toast.success("Repo saved");
    } catch (problem) {
      setError(errorMessage(problem));
    }
    setBusy(false);
  };
  return (
    <form noValidate onSubmit={(event) => void save(event)} className="space-y-4">
      <Field
        label="GitHub repo"
        type="url"
        inputMode="url"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="github.com/you/your-site"
        value={repo}
        onChange={(event) => setRepo(event.target.value)}
        error={error}
      />
      <Button type="submit" busy={busy}>
        Save repo
      </Button>
    </form>
  );
}

function SentryLink({ site }: { site: PublicSite }) {
  const link = useMutation(api.sites.linkSentry);
  const [form, setForm] = useState({ org: "", project: "", token: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (sentry: typeof form | null) => {
    setBusy(true);
    setError(null);
    try {
      await link({ siteId: site._id, clientId: clientId(), sentry });
      setForm({ org: "", project: "", token: "" });
      toast.success(sentry ? "Sentry linked" : "Sentry unlinked");
    } catch (problem) {
      setError(errorMessage(problem));
    }
    setBusy(false);
  };
  if (site.userSentry) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>
          Linked to{" "}
          <span className="font-mono text-[0.875rem]">
            {site.userSentry.org}/{site.userSentry.project}
          </span>
        </p>
        <Button busy={busy} onClick={() => void send(null)}>
          Unlink Sentry
        </Button>
      </div>
    );
  }
  const input = (name: keyof typeof form) => ({
    value: form[name],
    autoCapitalize: "none",
    spellCheck: false,
    onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }),
  });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void send(form);
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Org slug" placeholder="acme" autoComplete="off" {...input("org")} />
        <Field label="Project slug" placeholder="web-app" autoComplete="off" {...input("project")} />
      </div>
      <Field
        label="Auth token"
        type="password"
        autoComplete="off"
        hint="Needs only the event:read scope. It is stored on the server and never shown again."
        error={error}
        {...input("token")}
      />
      <Button type="submit" busy={busy}>
        Link Sentry
      </Button>
    </form>
  );
}

export function SiteSettings({ site }: { site: PublicSite }) {
  return (
    <div className="space-y-4">
      <Setting
        title="Daily re-check"
        about="Runs a Watch audit every day and tells you what is new, fixed or back again."
      >
        <Recheck site={site} />
      </Setting>
      <Setting
        title="Repo"
        about="Heal needs the source of the site. The repo has to be public, and Anneal never pushes to it."
      >
        <Repo key={site.repoUrl} site={site} />
      </Setting>
      <Setting
        title="Your Sentry"
        about="Pages with errors from real visitors get opened first, and their stack traces are used to find the cause."
      >
        <SentryLink site={site} />
      </Setting>
      <Setting
        title="Ownership"
        about="Once you prove the site is yours, Anneal presses its buttons, checks it for leaked keys and private data, and runs repro tests on the live site. Whatever a button tries to save is stopped."
      >
        <Ownership site={site} />
      </Setting>
    </div>
  );
}
