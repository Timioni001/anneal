import { usePaginatedQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { clock } from "@/lib/format";
import { Button, cx, Loading, Skeleton } from "./ui";

/** The log, newest first while it runs. */
export function Activity({ auditId, running }: { auditId: Id<"audits">; running: boolean }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.audits.listSteps,
    { auditId, order: "desc" },
    { initialNumItems: 40 },
  );
  if (status === "LoadingFirstPage") {
    return (
      <>
        <Loading label="Loading the activity log" />
        <Skeleton className="h-72" />
      </>
    );
  }
  return (
    <div>
      <p role="status" className="sr-only">
        {running ? results[0]?.message : ""}
      </p>
      <ol className="space-y-0.5">
        {results.map((step, index) => (
          <li
            key={step._id}
            className={cx(
              "grid grid-cols-[auto_auto_1fr] gap-x-3 rounded-sm py-1.5",
              index === 0 && running && "animate-rise",
            )}
          >
            <time
              dateTime={new Date(step.at).toISOString()}
              className="pt-0.5 font-mono text-[0.8125rem] text-ink-3 tabular-nums"
            >
              {clock(step.at)}
            </time>
            <span
              aria-hidden
              className={cx(
                "mt-2 size-2 rounded-full",
                step.level === "error" ? "bg-critical-fill" : step.level === "warn" ? "bg-medium-fill" : "bg-line-2",
                index === 0 && running && "animate-pulse-soft bg-ink",
              )}
            />
            <span className="min-w-0 break-words">
              {step.level !== "info" && (
                <span className="sr-only">{step.level === "error" ? "Error: " : "Note: "}</span>
              )}
              {step.message}
            </span>
          </li>
        ))}
      </ol>
      {status !== "Exhausted" && (
        <Button className="mt-4" busy={status === "LoadingMore"} onClick={() => loadMore(60)}>
          Show older steps
        </Button>
      )}
    </div>
  );
}
