import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateDiff } from "../../shared/diff";

const good = `--- a/src/cart.js
+++ b/src/cart.js
@@ -1,3 +1,3 @@
 function total(cart) {
-  return cart.discount.amount;
+  return cart.discount?.amount ?? 0;
 }`;

describe("validateDiff", () => {
  it("accepts a plain unified diff", () =>
    expect(validateDiff(good)).toMatchObject({ ok: true, files: ["src/cart.js"] }));
  it("unwraps a code fence", () => expect(validateDiff(`\`\`\`diff\n${good}\n\`\`\``).ok).toBe(true));
  it("fixes wrong line counts so git can apply it", () => {
    const dir = mkdtempSync(join(tmpdir(), "anneal-diff-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir });
    git("init", "-q");
    execFileSync("mkdir", ["src"], { cwd: dir });
    writeFileSync(join(dir, "src/cart.js"), "function total(cart) {\n  return cart.discount.amount;\n}\n");
    const check = validateDiff(good.replace("-1,3 +1,3", "-1,9 +1,7"));
    if (!check.ok) throw new Error(check.reason);
    writeFileSync(join(dir, "p.diff"), check.diff);
    git("apply", "p.diff");
    expect(readFileSync(join(dir, "src/cart.js"), "utf8")).toContain("?? 0");
  });
  it("accepts a new file and several files", () => {
    const check = validateDiff(`${good}\n--- /dev/null\n+++ b/src/new.js\n@@ -0,0 +1 @@\n+export {};`);
    expect(check).toMatchObject({ ok: true, files: ["src/cart.js", "src/new.js"] });
  });
  const withPath = (path: string) => good.replaceAll("src/cart.js", path);
  it.each([
    ["prose", "Change line 2 to use optional chaining."],
    ["an empty answer", ""],
    ["trailing prose", `${good}\nThat should do it.`],
    ["a no-op", good.replace(/^-.*\n/m, "").replace(/^\+ .*\n/m, "")],
    ["a path outside the repo", withPath("../../etc/passwd")],
    ["an absolute path", withPath("/etc/passwd")],
    ["a test file", withPath("src/cart.test.js")],
    ["a tests folder", withPath("tests/cart.js")],
    ["the test config", withPath("vitest.config.ts")],
    ["package.json", withPath("package.json")],
    ["a workflow", withPath(".github/workflows/ci.yml")],
    ["git internals", withPath(".git/hooks/pre-commit")],
    ["an env file", withPath(".env")],
    ["a rename", good.replace("+++ b/src/cart.js", "+++ b/src/other.js")],
    ["a binary patch", `GIT binary patch\n${good}`],
    ["a symlink", `new file mode 120000\n${good}`],
  ])("rejects %s", (_name, diff) => expect(validateDiff(diff).ok).toBe(false));
});
