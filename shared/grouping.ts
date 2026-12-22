import { findingKey, fingerprint } from "./fingerprint";
import { normalizeMessage } from "./normalize";
import { severityFor, severityRank, worstSeverity } from "./severity";
import { pathOf } from "./site";
import type { PageResult, RawError, Severity } from "./types";

/** A site that does not exist, used to ask who may read an answer. */
export const FOREIGN_ORIGIN = "https://other-site.example";

export interface GroupedError {
  key: string;
  fingerprint: string[];
  errors: RawError[];
  severity: Severity;
}

/** Local grouping by fingerprint. Sentry's answer is applied on top with mergeByIssue. */
export function groupErrors(errors: readonly RawError[], keyPages: ReadonlySet<string>): GroupedError[] {
  const groups = new Map<string, GroupedError>();
  for (const error of errors) {
    const key = findingKey(error.category, error.path, error.message);
    const severity = severityFor({
      kind: error.kind,
      isKeyPage: keyPages.has(error.pageUrl),
      thirdParty: error.thirdParty,
      credentials: error.security?.credentials ?? false,
      isLink: error.control?.role === "link",
      ...(error.exchange?.status !== undefined ? { status: error.exchange.status } : {}),
    });
    const group = groups.get(key);
    if (group) {
      group.errors.push(error);
      group.severity = worstSeverity([group.severity, severity]);
    } else {
      groups.set(key, {
        key,
        fingerprint: fingerprint(error.category, error.path, error.message),
        errors: [error],
        severity,
      });
    }
  }
  return [...groups.values()];
}

/** Two keys that Sentry put in one issue become one finding. The worst one names it. */
export function mergeByIssue(groups: readonly GroupedError[], issueOf: ReadonlyMap<string, string>): GroupedError[] {
  const merged = new Map<string, GroupedError>();
  const ordered = [...groups].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.key.localeCompare(b.key),
  );
  for (const group of ordered) {
    const id = issueOf.get(group.key) ?? `local:${group.key}`;
    const target = merged.get(id);
    if (target) target.errors.push(...group.errors);
    else merged.set(id, { ...group, errors: [...group.errors] });
  }
  return [...merged.values()];
}

const short = (text: string, max = 160): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function summarize(error: RawError): string {
  const text = describe(error);
  return error.control && error.kind !== "dead_control" ? short(`Pressing "${error.control.label}": ${text}`) : text;
}

function describe(error: RawError): string {
  const status = error.exchange?.status;
  switch (error.kind) {
    case "uncaught":
    case "console":
      return short(error.message.split("\n")[0]!);
    case "document_error":
      return status ? `${error.path} answers with ${status}` : short(error.message);
    case "broken_link":
      return `A link to ${error.path} is dead (${status ?? "no answer"})`;
    case "broken_asset":
      return short(`${error.path} does not load${status ? ` (${status})` : ""}`);
    case "http_error":
      return short(`${error.exchange?.method ?? "GET"} ${error.path} answers with ${status ?? "an error"}`);
    case "request_failed":
      return short(`${error.exchange?.method ?? "GET"} ${error.path} gets no answer`);
    case "mixed_content":
      return short(`Loads ${error.exchange?.url ?? error.path} without https`);
    case "dead_control":
    case "leaked_secret":
    case "exposed_file":
    case "exposed_data":
    case "readable_cookie":
    case "open_cors":
    case "open_admin":
      return short(error.message);
    case "slow":
      return `${error.path} takes too long to load`;
  }
}

/** How to see it, and what a code change alone does not undo. */
function securitySteps(error: RawError): string[] {
  const url = error.exchange?.url ?? error.pageUrl;
  switch (error.kind) {
    case "leaked_secret":
      return [
        `Open ${url}`,
        "Search the file for the start of the key",
        "Make a new key and switch the old one off. Anyone may already have copied it, so removing it from the code is not enough",
      ];
    case "exposed_file":
      return [
        `Open ${url} in a private window`,
        "The file opens",
        "Block the address, then replace every password and key that was in the file",
      ];
    case "exposed_data":
      return [
        `Open ${error.pageUrl} in a private window, without signing in`,
        `Look at the answer from ${url} in the network tab`,
        `It holds ${(error.security?.fields ?? []).join(", ")}`,
      ];
    case "readable_cookie":
      return [
        `Open ${error.pageUrl}`,
        `Run document.cookie in the console. It shows ${error.security?.cookie ?? "the cookie"}`,
        "Any script on the page can take it and act as the visitor",
      ];
    case "open_cors":
      return [
        `Ask for ${url} with the header "Origin: ${FOREIGN_ORIGIN}"`,
        "The answer allows that origin, and allows cookies with it",
        "Any website a signed-in visitor opens can read this answer in their name",
      ];
    default:
      return [`Open ${url} in a private window, without signing in`, "The page opens and shows its controls"];
  }
}

/** Steps a person can follow to see the bug. */
export function stepsFor(error: RawError, page: PageResult | undefined): string[] {
  if (error.category === "security") return securitySteps(error);
  const steps = error.onCopy
    ? ["Start the repo on your machine", `Open ${pathOf(error.pageUrl)}`]
    : [`Open ${error.pageUrl}`];
  if (error.control) steps.push(`Press "${error.control.label}"`);
  switch (error.kind) {
    case "uncaught":
    case "console":
      if (!error.control) steps.push("Wait for the page to finish loading");
      steps.push(`The browser console shows: ${short(error.message, 300)}`);
      break;
    case "dead_control":
      steps.push("Nothing happens");
      break;
    case "document_error":
      steps.push(
        error.exchange?.status
          ? `The server answers with ${error.exchange.status}`
          : `The page does not load (${error.exchange?.failure ?? "timeout"})`,
      );
      break;
    case "broken_link":
      steps.push(
        `Follow the link to ${error.exchange?.url ?? error.path}`,
        `The server answers with ${error.exchange?.status ?? "an error"}`,
      );
      break;
    case "mixed_content":
      steps.push(`The https page asks for ${error.exchange?.url ?? "a file"} over plain http`);
      break;
    case "slow":
      steps.push(`Loading takes ${page?.loadMs ? `${(page.loadMs / 1000).toFixed(1)} seconds` : "too long"}`);
      break;
    default:
      steps.push(
        `The page requests ${error.exchange?.url ?? error.path}`,
        error.exchange?.status
          ? `The answer is ${error.exchange.status}`
          : `The request fails (${error.exchange?.failure ?? "no answer"})`,
      );
  }
  return steps;
}

/** Whether a production issue from the user's Sentry is the bug the browser just hit. */
export function matchesUserIssue(error: RawError, issueTitle: string): boolean {
  if (error.kind !== "uncaught" && error.kind !== "console") return false;
  const seen = normalizeMessage(error.message);
  const known = normalizeMessage(issueTitle);
  return seen === known || (known.length > 12 && seen.includes(known)) || (seen.length > 12 && known.includes(seen));
}
