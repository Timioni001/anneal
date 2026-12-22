"use node";
import * as Sentry from "@sentry/node";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";

/** A failure with a message written for the person reading the audit. */
export class AuditError extends Error {}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new AuditError(`${name} is not set. Add it to this Convex deployment's environment variables.`);
  return value;
}

const PRESENT: Record<"watch" | "heal", string[]> = {
  watch: [
    "FIRECRAWL_API_KEY",
    "DAYTONA_API_KEY",
    "SENTRY_DSN",
    "SENTRY_AUTH_TOKEN",
    "SENTRY_ORG",
    "SENTRY_FINDINGS_PROJECT",
  ],
  heal: ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL"],
};

/** Says everything that is missing at once, before any paid work starts. */
export function checkEnv(mode: "watch" | "heal"): void {
  const names = mode === "heal" ? [...PRESENT.watch, ...PRESENT.heal] : PRESENT.watch;
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length === 0) return;
  throw new AuditError(
    `Anneal is not fully set up. Add ${missing.join(", ")} to this Convex deployment's environment variables, then start again.`,
  );
}

let backendClient: Sentry.NodeClient | null = null;

/** A client of its own instead of Sentry.init, so nothing global leaks between functions. */
export function createSentryClient(dsn: string, bufferSize = 64): Sentry.NodeClient {
  const client = new Sentry.NodeClient({
    dsn,
    integrations: [],
    transport: Sentry.makeNodeTransport,
    transportOptions: { bufferSize },
    stackParser: Sentry.defaultStackParser,
    dataCollection: { userInfo: false, cookies: false },
  });
  client.init();
  return client;
}

/** Reports a fault in Anneal itself. Tagged apart from findings, which use audit_id. */
export async function captureBackendError(error: unknown, where: string, auditId?: string): Promise<void> {
  console.error(`[${where}]`, error);
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    backendClient ??= createSentryClient(dsn);
    const scope = new Sentry.Scope();
    scope.setClient(backendClient);
    scope.setTags({ anneal_backend: "true", where, ...(auditId ? { backend_audit_id: auditId } : {}) });
    scope.captureException(error);
    await backendClient.flush(3000);
  } catch (reportError) {
    console.error("could not report to Sentry", reportError);
  }
}

/**
 * Wraps a phase. A known problem fails the audit with its own message. Anything
 * else is captured in Sentry, and the reader sees a plain message instead.
 */
export async function runPhase<T>(
  ctx: ActionCtx,
  auditId: Id<"audits">,
  where: string,
  fallback: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const known = error instanceof AuditError;
    if (!known) await captureBackendError(error, where, auditId);
    const message = known ? error.message : fallback;
    await ctx.runMutation(internal.pipeline.fail, { auditId, message });
    throw new ConvexError({ code: "audit_failed", message });
  }
}
