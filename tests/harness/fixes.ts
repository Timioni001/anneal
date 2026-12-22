interface Fix {
  explanation: string;
  diff: string;
  regression_test: string;
}

const errorTest = `import { test, expect } from "@playwright/test";
test("the notice is marked ready", async ({ page }) => {
  await page.goto(process.env.BASE_URL + "/javascript_error");
  await expect(page.locator("#notice")).toHaveAttribute("data-ready", /.*/, { timeout: 3000 });
});
`;
const imageTest = (name: string) => `import { test, expect } from "@playwright/test";
test("${name} is not requested", async ({ page }) => {
  await page.goto(process.env.BASE_URL + "/broken_images");
  await expect(page.locator('img[src="${name}"]')).toHaveCount(0);
});
`;

/** Scripted answers. The first crash patch breaks the repo's own test, so the retry path runs too. */
export function nextFix(prompt: string, earlier: number): Fix | null {
  if (prompt.includes("asdf.jpg does not load") || prompt.includes("hjkl.jpg does not load")) {
    const name = prompt.includes("asdf.jpg does not load") ? "asdf.jpg" : "hjkl.jpg";
    const removed = (file: string) =>
      file === name ? `-<img src="${file}" />\n+<img src="avatar.svg" />` : ` <img src="${file}" />`;
    return {
      explanation: `The page asked for ${name}, which is not in the repo. It now uses the avatar that is.`,
      diff: `--- a/pages/images.html\n+++ b/pages/images.html\n@@ -3,4 +3,4 @@\n <h3>Broken Images</h3>\n${removed("asdf.jpg")}\n${removed("hjkl.jpg")}\n <img src="avatar.svg" />\n`,
      regression_test: imageTest(name),
    };
  }
  if (prompt.includes("does nothing when pressed")) {
    return {
      explanation: "No code was attached to the button. It now welcomes the visitor.",
      diff: `--- a/pages/home.html\n+++ b/pages/home.html\n@@ -1,2 +1,3 @@\n <!doctype html><title>Home</title><h1>Home</h1>\n <button id="start">Get started</button>\n+<script>document.getElementById("start").onclick = () => (document.querySelector("h1").textContent = "Welcome");</script>\n`,
      regression_test: `import { test, expect } from "@playwright/test";
test("Get started welcomes the visitor", async ({ page }) => {
  await page.goto(process.env.BASE_URL + "/");
  await page.getByRole("button", { name: "Get started" }).click();
  await expect(page.locator("h1")).toHaveText("Welcome", { timeout: 3000 });
});
`,
    };
  }
  if (!prompt.includes("xyz")) return null;
  const header =
    "--- a/static/load.js\n+++ b/static/load.js\n@@ -1,4 +1,4 @@\n function loadError() {\n-  var xx = document.propertyThatDoesNotExist.xyz;\n";
  if (earlier === 0) {
    return {
      explanation: "Removes the line that throws.",
      diff: `${header}-  document.getElementById("notice").dataset.ready = String(xx);\n+  document.getElementById("notice").setAttribute("data-ready", "yes");\n }\n`,
      regression_test: errorTest,
    };
  }
  return {
    explanation:
      "The script read a property of an object that does not exist. It now reads it only when the object is there.",
    // The line counts are wrong on purpose. Anneal has to correct them.
    diff: `${header}+  var xx = document.propertyThatDoesNotExist?.xyz;\n   document.getElementById("notice").dataset.ready = String(xx);\n }\n`,
    regression_test: errorTest,
  };
}

/** Makes the example shop's sort fast. Once that is in, there is nothing more to offer. */
export function nextRewrite(prompt: string, attempts: number): Record<string, string> | null {
  if (attempts > 0 || !prompt.includes("one swap at a time")) return null;
  return {
    title: "Replaced the slow catalogue sort",
    explanation:
      "The catalogue was sorted by comparing everything with everything. The built-in sort gives the same order.",
    diff: `--- a/public/js/catalogue.js
+++ b/public/js/catalogue.js
@@ -1,10 +1,6 @@
-// Sorts the catalogue by comparing everything with everything, one swap at a time.
+// Sorts the catalogue. The built-in sort keeps equal items in order.
 window.sortBy = function (items, key) {
-  const list = items.slice();
-  for (let i = 0; i < list.length; i++)
-    for (let j = 0; j < list.length - 1; j++)
-      if (key(list[j]) > key(list[j + 1])) [list[j], list[j + 1]] = [list[j + 1], list[j]];
-  return list;
+  return items.slice().sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0));
 };
 window.stock = window.sortBy(Array.from({ length: 2200 }, (_, i) => (i * 7919) % 2203), (n) => n);
`,
  };
}
