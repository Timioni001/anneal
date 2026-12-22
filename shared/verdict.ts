export type Verdict = "pass" | "fail" | "error";

/**
 * Reads a Playwright run. "fail" means an assertion failed, which is what proves a
 * bug. A test that could not run (no server, bad syntax) proves nothing.
 */
export function readVerdict(exitCode: number, output: string): Verdict {
  const text = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
  if (exitCode === 0) return /\b[1-9]\d* passed\b/.test(text) ? "pass" : "error";
  return /Error: (.{0,300}\n+\s*)?expect\(/.test(text) ? "fail" : "error";
}
