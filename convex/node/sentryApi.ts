"use node";
import { z } from "zod";
import { AuditError } from "./errors";

const base = (): string => (process.env.SENTRY_API_URL ?? "https://sentry.io").replace(/\/+$/, "");

export class SentryApiError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`Sentry answered ${status} for ${path}`);
  }
}

async function get(path: string, token: string): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${base()}/api/0${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return (await response.json()) as unknown;
    await response.body?.cancel();
    if ((response.status === 429 || response.status >= 500) && attempt < 3) {
      const wait = Number(response.headers.get("retry-after")) * 1000 || 1000 * 2 ** attempt;
      await new Promise((done) => setTimeout(done, Math.min(wait, 10_000)));
      continue;
    }
    throw new SentryApiError(response.status, path.split("?")[0]!);
  }
}

const Issue = z.object({
  id: z.coerce.string(),
  title: z.string(),
  permalink: z.string().nullish(),
  culprit: z.string().nullish(),
  count: z.coerce.string().nullish(),
});
export type SentryIssue = z.infer<typeof Issue>;

export async function searchIssues(
  org: string,
  token: string,
  query: string,
  sort: "freq" | "date",
  limit = 100,
): Promise<SentryIssue[]> {
  const params = new URLSearchParams({ query, sort, limit: String(limit), statsPeriod: "14d" });
  return z.array(Issue).parse(await get(`/organizations/${encodeURIComponent(org)}/issues/?${params}`, token));
}

/** The issue an event was grouped into, or null while Sentry is still processing it. */
export async function resolveEventGroup(org: string, token: string, eventId: string): Promise<string | null> {
  try {
    const body = await get(`/organizations/${encodeURIComponent(org)}/eventids/${eventId}/`, token);
    return z.object({ groupId: z.coerce.string() }).parse(body).groupId;
  } catch (error) {
    if (error instanceof SentryApiError && error.status === 404) return null;
    throw error;
  }
}

const Frame = z.object({
  function: z.string().nullish(),
  filename: z.string().nullish(),
  absPath: z.string().nullish(),
  lineNo: z.number().nullish(),
  colNo: z.number().nullish(),
});
const Event = z.object({
  title: z.string().nullish(),
  tags: z.array(z.object({ key: z.string(), value: z.string().nullish() })).nullish(),
  entries: z.array(z.object({ type: z.string(), data: z.unknown() })).nullish(),
});
const ExceptionData = z.object({
  values: z.array(
    z.object({
      type: z.string().nullish(),
      value: z.string().nullish(),
      stacktrace: z.object({ frames: z.array(Frame).nullish() }).nullish(),
    }),
  ),
});

export interface IssueDetail {
  id: string;
  /** Error as the browser would print it: "TypeError: x is undefined". */
  title: string;
  /** Absolute URL or a path, whichever Sentry has. */
  location: string | null;
  stackTrace: string | null;
}

export async function issueDetail(org: string, token: string, issue: SentryIssue): Promise<IssueDetail> {
  const event = Event.parse(
    await get(`/organizations/${encodeURIComponent(org)}/issues/${encodeURIComponent(issue.id)}/events/latest/`, token),
  );
  const entry = (type: string): unknown => event.entries?.find((e) => e.type === type)?.data;
  const tag = (key: string) => event.tags?.find((t) => t.key === key)?.value ?? null;
  const request = z.object({ url: z.string().nullish() }).safeParse(entry("request"));
  const parsed = ExceptionData.safeParse(entry("exception"));
  const exception = parsed.success ? parsed.data.values.at(-1) : undefined;
  const frames = exception?.stacktrace?.frames ?? [];
  const title = exception?.type ? `${exception.type}: ${exception.value ?? ""}` : issue.title;
  const transaction = tag("transaction");
  return {
    id: issue.id,
    title,
    location:
      (request.success ? request.data.url : null) ??
      tag("url") ??
      (transaction && /^\/[^\s:[\]{}*]*$/.test(transaction) ? transaction : null),
    stackTrace: frames.length
      ? [
          title,
          // Sentry lists the oldest call first. Browsers print the newest first.
          ...[...frames]
            .reverse()
            .slice(0, 20)
            .map(
              (f) =>
                `    at ${f.function ?? "<anonymous>"} (${f.absPath ?? f.filename ?? "?"}:${f.lineNo ?? 0}:${f.colNo ?? 0})`,
            ),
        ].join("\n")
      : null,
  };
}

export function explainUserSentryError(error: unknown): string {
  if (error instanceof SentryApiError && (error.status === 401 || error.status === 403)) {
    return "Your Sentry token was refused. It needs the event:read scope. Continuing without your Sentry issues.";
  }
  if (error instanceof SentryApiError && error.status === 404) {
    return "Your Sentry org or project was not found. Continuing without your Sentry issues.";
  }
  if (error instanceof AuditError) return error.message;
  return "Your Sentry project could not be read. Continuing without your Sentry issues.";
}
