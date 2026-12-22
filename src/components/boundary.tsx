import { ConvexError } from "convex/values";
import { Component, type ReactNode } from "react";
import { Button, LinkButton } from "./ui";

export function Missing({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="shell flex min-h-[60svh] flex-col items-start justify-center gap-5">
      <h1 className="text-title">{title}</h1>
      <p className="max-w-prose text-ink-2">{children}</p>
      <LinkButton href="/" variant="primary">
        Start a new audit
      </LinkButton>
    </div>
  );
}

/** Keyed by path, so moving to another page clears the error. */
export class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // A mistyped id in the address fails validation before the query runs.
    if (/ArgumentValidationError|Invalid argument|Unable to decode|does not match the table/i.test(error.message)) {
      return (
        <Missing title="This page does not exist">
          The link is incomplete or mistyped. Ask for it again, or start your own audit.
        </Missing>
      );
    }
    return (
      <div className="shell flex min-h-[60svh] flex-col items-start justify-center gap-5">
        <h1 className="text-title">This page stopped working</h1>
        <p role="alert" className="max-w-prose text-ink-2">
          {error instanceof ConvexError
            ? "The server refused that request."
            : "It may be a lost connection or a new version of Anneal."}{" "}
          Reload to try again. Your audits are safe.
        </p>
        <Button variant="primary" onClick={() => location.reload()}>
          Reload the page
        </Button>
      </div>
    );
  }
}
