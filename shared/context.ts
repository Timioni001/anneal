/** Finds the source files that matter for a bug, from its stack trace and message. */

/** `http://localhost:5173/src/cart.js?t=1:12:3` becomes `src/cart.js`. */
export function filesFromStack(stack: string): string[] {
  const found = new Set<string>();
  for (const line of stack.split("\n")) {
    const match =
      /((?:https?|webpack(?:-internal)?|file):\/\/\/?[^\s)]+?|(?:\/|\.\/)[^\s()]+?):\d+(?::\d+)?\)?\s*$/.exec(
        line.trim(),
      );
    if (!match) continue;
    const path = match[1]!
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/^webpack(-internal)?:\/\/\/?(\([^)]*\)\/)?/, "")
      .replace(/^file:\/\//, "")
      .replace(/[?#].*$/, "")
      .replace(/^\/?@fs/, "")
      .replace(/^(\.?\/)+/, "");
    if (path && !path.includes("node_modules") && /\.[a-z]+$/i.test(path)) found.add(path);
  }
  return [...found];
}

const COMMON = new Set(
  "error typeerror referenceerror syntaxerror cannot read properties property undefined null reading setting function answered failed object unexpected token uncaught page link image http https https localhost loads over plain does display takes long load html index not defined constructor iterable assignment constant variable".split(
    " ",
  ),
);

/** Words worth grepping for: identifiers in the message and names in the URL. */
export function searchTerms(message: string, path: string): string[] {
  const words = [...message.matchAll(/[A-Za-z_$][\w$-]{2,}/g), ...path.matchAll(/[A-Za-z_][\w.-]{2,}/g)].map(
    (m) => m[0],
  );
  const terms = words.filter((word) => !COMMON.has(word.toLowerCase()) && !/^(GET|POST|net|ERR_\w+)$/.test(word));
  return [...new Set(terms)].slice(0, 8);
}

/** Where a security problem comes from: the start of the key, the address, the cookie, or the code that sets the header. */
export function securityTerms(message: string, path: string): string[] {
  const key = /\(([^()…]{3,})…/.exec(message)?.[1];
  const cookie = /cookie (\S+)$/.exec(message)?.[1];
  const address = path.split("?")[0]!;
  const last = address.split("/").filter(Boolean).pop();
  return [
    ...(key ? [key] : []),
    ...(cookie ? [cookie, "httpOnly", "cookie("] : []),
    ...(message.startsWith("Any website") ? ["Access-Control-Allow", "cors("] : []),
    ...(/service role/.test(message) ? ["service_role", "SERVICE_ROLE"] : []),
    ...(address.length > 1 ? [address] : []),
    ...(last && last.length > 2 ? [last] : []),
  ];
}

/** Picks repo files for a stack path: an exact match first, then the same file name. */
export function matchRepoFile(stackPath: string, repoFiles: readonly string[]): string | null {
  const exact =
    repoFiles.find((file) => file === stackPath) ?? repoFiles.find((file) => file.endsWith(`/${stackPath}`));
  if (exact) return exact;
  const name = stackPath.split("/").pop()!;
  const same = repoFiles.filter((file) => file.split("/").pop() === name);
  return same.length === 1 ? same[0]! : null;
}
