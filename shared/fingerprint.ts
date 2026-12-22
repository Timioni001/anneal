import { createHash } from "node:crypto";
import { normalizeMessage } from "./normalize";
import type { Category } from "./types";

/**
 * Stable identity of a bug on a site: category, path and normalized message.
 * Sentry groups on this plus the site id, so two sites never share an issue.
 */
export function fingerprint(category: Category, path: string, message: string): string[] {
  return [category, normalizePath(path), normalizeMessage(message)];
}

/** Ids in a path vary between visits. The route does not. */
export function normalizePath(path: string): string {
  const [pathname = "/"] = path.split(/[?#]/);
  const cleaned = pathname
    .split("/")
    .map((part) =>
      /^\d+$/.test(part) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(part) || /^[0-9a-f]{16,}$/i.test(part) ? ":id" : part,
    )
    .join("/");
  return cleaned.length > 1 ? cleaned.replace(/\/+$/, "") || "/" : "/";
}

export function findingKey(category: Category, path: string, message: string): string {
  return createHash("sha256")
    .update(fingerprint(category, path, message).join("\u0000"))
    .digest("hex")
    .slice(0, 20);
}
