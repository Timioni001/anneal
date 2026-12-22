export type DiffCheck = { ok: true; diff: string; files: string[] } | { ok: false; reason: string };

const MAX_DIFF_BYTES = 60_000;
const MAX_FILES = 8;

/** Files a fix must not touch. Otherwise a "fix" could edit the checks that judge it. */
const PROTECTED: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /(^|\/)(__tests__|__mocks__|tests?|e2e|cypress|specs?)\//i,
    reason: "changes the repo's tests",
  },
  { pattern: /\.(test|spec|cy)\.[cm]?[jt]sx?(\.snap)?$/i, reason: "changes the repo's tests" },
  {
    pattern: /(^|\/)(vitest|jest|playwright|cypress|karma|ava|mocha)\.(config|setup)[^/]*$/i,
    reason: "changes the test setup",
  },
  { pattern: /(^|\/)\.mocharc[^/]*$/i, reason: "changes the test setup" },
  {
    pattern: /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/,
    reason: "changes the package manifest or lockfile",
  },
  { pattern: /(^|\/)(\.git|\.github|\.husky|node_modules)\//, reason: "changes repo tooling" },
  { pattern: /(^|\/)\.env/, reason: "changes an environment file" },
];

function readPath(line: string, prefix: "--- " | "+++ "): string | null {
  const raw = line.slice(prefix.length).split("\t")[0]!.trim();
  if (raw === "/dev/null") return raw;
  if (raw.startsWith('"')) return null;
  return raw.replace(/^[ab]\//, "");
}

function pathProblem(path: string): string | null {
  if (!path || path.startsWith("/") || path.includes("\\") || path.includes("\0")) {
    return `uses an unsafe path (${path})`;
  }
  if (path.split("/").some((part) => part === ".." || part === ".")) {
    return `reaches outside the repo (${path})`;
  }
  const hit = PROTECTED.find((rule) => rule.pattern.test(path));
  return hit ? `${hit.reason} (${path})` : null;
}

/**
 * Accepts only a plain unified diff of source files. Hunk line counts are
 * recomputed, because models often miscount them in an otherwise correct patch.
 */
export function validateDiff(input: string): DiffCheck {
  const fail = (reason: string): DiffCheck => ({ ok: false, reason: `The patch ${reason}.` });
  const fenced = /^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/i.exec(input);
  const text = (fenced?.[1] ?? input).replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
  if (!text) return fail("is empty");
  if (text.length > MAX_DIFF_BYTES) return fail("is too large");
  if (/^(GIT binary patch|Binary files )/m.test(text)) return fail("contains binary data");
  if (/^(old|new|deleted file|new file) mode (120000|160000)/m.test(text)) {
    return fail("creates a symlink or submodule");
  }

  const lines = text.split("\n");
  const out: string[] = [];
  const files = new Set<string>();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^(rename|copy) (from|to) /.test(line)) return fail("renames or copies files");
    if (!line.startsWith("--- ")) {
      if (line.startsWith("@@")) return fail("has a hunk with no file header");
      // git metadata lines are optional and are rebuilt from the --- and +++ lines.
      if (!/^(diff --git|index |(old|new) mode|(new|deleted) file mode|$)/.test(line)) {
        return fail("contains text that is not part of a unified diff");
      }
      i++;
      continue;
    }
    const next = lines[i + 1];
    if (!next?.startsWith("+++ ")) return fail("has a file header with no +++ line");
    const from = readPath(line, "--- ");
    const to = readPath(next, "+++ ");
    if (from === null || to === null) return fail("has an unreadable file name");
    if (from === "/dev/null" && to === "/dev/null") return fail("names no file");
    for (const path of [from, to]) {
      if (path === "/dev/null") continue;
      const problem = pathProblem(path);
      if (problem) return fail(problem);
    }
    if (from !== "/dev/null" && to !== "/dev/null" && from !== to) {
      return fail("renames or copies files");
    }
    const path = to === "/dev/null" ? from : to;
    files.add(path);
    if (files.size > MAX_FILES) return fail(`touches more than ${MAX_FILES} files`);
    out.push(`diff --git a/${path} b/${path}`);
    if (from === "/dev/null") out.push("new file mode 100644");
    if (to === "/dev/null") out.push("deleted file mode 100644");
    out.push(from === "/dev/null" ? "--- /dev/null" : `--- a/${from}`);
    out.push(to === "/dev/null" ? "+++ /dev/null" : `+++ b/${to}`);
    i += 2;

    let hunks = 0;
    let shift = 0;
    while (i < lines.length && lines[i]!.startsWith("@@")) {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(lines[i]!);
      if (!header) return fail("has a malformed hunk header");
      i++;
      const body: string[] = [];
      while (i < lines.length && !/^(@@|diff --git )/.test(lines[i]!)) {
        const bodyLine = lines[i]!;
        // "--- x" followed by "+++ y" starts the next file, not a removed line.
        if (bodyLine.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) break;
        // Editors and models strip the single space from blank context lines.
        body.push(bodyLine === "" ? " " : bodyLine);
        i++;
      }
      // A trailing blank may be padding between files. Losing one line of context is harmless.
      while (body[body.length - 1] === " ") body.pop();
      if (!body.every((l) => /^[ +\-\\]/.test(l))) {
        return fail("contains text that is not part of a unified diff");
      }
      const removed = body.filter((l) => l[0] === "-").length;
      const added = body.filter((l) => l[0] === "+").length;
      const context = body.filter((l) => l[0] === " ").length;
      if (removed + added === 0) return fail("has a hunk that changes nothing");
      const oldStart = Number(header[1]);
      const newStart = removed + context === 0 ? 1 : oldStart + shift;
      out.push(`@@ -${oldStart},${removed + context} +${newStart},${added + context} @@${header[3]}`);
      out.push(...body);
      shift += added - removed;
      hunks++;
    }
    if (hunks === 0) return fail("has a file with no changes");
  }
  if (files.size === 0) return fail("contains no file changes");
  return { ok: true, diff: `${out.join("\n")}\n`, files: [...files] };
}
