import { ConvexError } from "convex/values";

const KEY = "anneal-client";
let memory: string | null = null;

/** A random id for this browser. It is what lets you, and nobody else, manage your sites. */
export function clientId(): string {
  if (memory) return memory;
  try {
    memory = localStorage.getItem(KEY);
  } catch {
    // Storage is blocked. The id then lasts until the tab closes.
  }
  if (!memory) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    memory = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      localStorage.setItem(KEY, memory);
    } catch {
      // As above.
    }
  }
  return memory;
}

/** The backend writes its errors for people. Anything else is a connection or code problem. */
export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | undefined;
    if (data?.message) return data.message;
  }
  return navigator.onLine
    ? "Something went wrong on our side. Try again in a moment."
    : "You are offline. Reconnect and try again.";
}
