/** Checks a model-written test before it runs. The sandbox is the real boundary. This catches useless tests. */
export function regressionTestProblem(code: string): string | null {
  if (code.length > 20_000) return "The regression test is too long.";
  if (!/from\s+["']@playwright\/test["']/.test(code)) return "The regression test does not import @playwright/test.";
  if (!/\btest\s*\(/.test(code) || !/\bexpect\s*[.(]/.test(code))
    return "The regression test has no test or no assertion.";
  if (/\btest\s*\.\s*(skip|fixme|fail|only)\b/.test(code)) return "The regression test skips itself.";
  if (!code.includes("BASE_URL")) return "The regression test does not read BASE_URL.";
  return null;
}

export const stripFence = (text: string): string => /^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/i.exec(text)?.[1] ?? text;
