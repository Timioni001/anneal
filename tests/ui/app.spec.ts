import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { makeKeyPair, seal } from "../../shared/seal";

const CLIENT = "ui-tests-0123456789abcdef";
const SIZES = [
  { name: "small phone", width: 320, height: 568 },
  { name: "phone", width: 390, height: 844 },
  { name: "phone on its side", width: 844, height: 390 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "ultrawide", width: 2560, height: 1080 },
];

const test = base.extend<{ failures: string[] }>({
  // Any console error or crash fails the test that caused it.
  failures: [
    async ({ page }, use) => {
      const failures: string[] = [];
      page.on("pageerror", (error) => failures.push(error.message));
      page.on("console", (line) => line.type() === "error" && failures.push(line.text()));
      await page.addInitScript((id) => localStorage.setItem("anneal-client", id), CLIENT);
      await use(failures);
      expect(failures).toEqual([]);
    },
    { auto: true },
  ],
});

interface Paths {
  site: string;
  audit: string;
  finding: string;
  run: string;
}
/** Follows the interface the way a person would, so the ids never need to be known. */
async function findPaths(page: Page): Promise<Paths> {
  await page.goto("/sites");
  await page
    .getByRole("main")
    .getByRole("link", { name: /the-internet/ })
    .click();
  await expect(page.getByRole("heading", { name: "Audits" })).toBeVisible();
  const site = new URL(page.url()).pathname;
  await page.getByRole("main").getByRole("link", { name: /Heal/ }).first().click();
  await expect(page.getByRole("tab", { name: /Findings/ })).toBeVisible();
  const audit = new URL(page.url()).pathname;
  await page.getByRole("link", { name: /TypeError/ }).click();
  await expect(page.getByRole("heading", { name: "Repro test" })).toBeVisible();
  const finding = new URL(page.url()).pathname;
  await page.goto("/evolve");
  await page
    .getByRole("main")
    .getByRole("link", { name: /Example shop/ })
    .click();
  await expect(page.getByRole("heading", { name: "Family tree" })).toBeVisible();
  return { site, audit, finding, run: new URL(page.url()).pathname };
}

const ready = async (page: Page) => {
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("main .animate-pulse-soft[aria-hidden]")).toHaveCount(0);
};

for (const size of SIZES) {
  test(`every page fits a ${size.name}`, async ({ page }) => {
    await page.setViewportSize(size);
    const { site, audit, finding, run } = await findPaths(page);
    for (const path of [
      "/",
      "/check",
      "/evolve",
      "/verify",
      run,
      "/sites",
      site,
      `${site}?tab=bugs`,
      `${site}?tab=settings`,
      audit,
      `${audit}?tab=proofs`,
      `${audit}?tab=buttons`,
      `${audit}?tab=pages`,
      `${audit}?tab=activity`,
      finding,
      "/nowhere",
    ]) {
      await page.goto(path);
      await ready(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("button, a[href], input, [role=tab]")]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            const inline =
              el.closest("p, dd, li span") && getComputedStyle(el).display.startsWith("inline") && el.tagName === "A";
            const hidden =
              box.width <= 1 || getComputedStyle(el).visibility === "hidden" || el.className.includes("sr-only");
            return !hidden && !inline && box.height < 43.5;
          })
          .map(
            (el) =>
              `${el.tagName} "${el.textContent?.slice(0, 40)}" ${Math.round(el.getBoundingClientRect().height)}px`,
          ),
      );
      // Calendar days and path links are dense by nature. Every other control needs a full-size target.
      expect(
        small.filter((line) => !/^A "(\d{1,2}|\/)/.test(line)),
        `${path} has small targets`,
      ).toEqual([]);
    }
  });
}

for (const theme of ["light", "dark"]) {
  test(`has no accessibility violations in the ${theme} theme`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript((value) => localStorage.setItem("anneal-theme", value), theme);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { site, audit, finding, run } = await findPaths(page);
    for (const path of [
      "/",
      "/check",
      "/evolve",
      "/verify",
      run,
      "/sites",
      site,
      `${site}?tab=bugs`,
      `${site}?tab=settings`,
      audit,
      `${audit}?tab=proofs`,
      `${audit}?tab=buttons`,
      `${audit}?tab=pages`,
      `${audit}?tab=activity`,
      finding,
      "/nowhere",
    ]) {
      await page.goto(path);
      await ready(page);
      await page.waitForTimeout(700);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join(" | ")}`),
      ).toEqual([]);
    }
  });
}

test("explains a bad address and a private one before sending anything", async ({ page }) => {
  await page.goto("/check");
  const url = page.getByLabel("Your site", { exact: true });
  await page.getByRole("button", { name: "Start Watch audit" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(url).toBeFocused();
  await url.fill("http://localhost:3000");
  await page.getByRole("button", { name: "Start Watch audit" }).click();
  await expect(url).toHaveAttribute("aria-invalid", "true");
  await page.getByText("Heal", { exact: true }).click();
  await url.fill("example.com");
  await page.getByLabel("Its public GitHub repo").fill("https://gitlab.com/a/b");
  await page.getByRole("button", { name: "Start Heal audit" }).click();
  await expect(page.getByLabel("Its public GitHub repo")).toBeFocused();
  await page.reload();
  await expect(url).toHaveValue("example.com");
});

test("explains a bad repo before sending anything", async ({ page }) => {
  await page.goto("/evolve");
  const repo = page.getByLabel("Your public GitHub repo");
  for (const bad of ["", "https://gitlab.com/a/b"]) {
    await repo.fill(bad);
    await page.getByRole("button", { name: "Evolve my app" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(repo).toBeFocused();
  }
});

test("shows how the winner came about, races it and hands over its patch", async ({ page }) => {
  const { run } = await findPaths(page);
  await page.goto(run);
  await expect(page.locator("h1")).toHaveText(/^[\d.]+ s is now [\d.]+ s$/);
  const versions = page.getByRole("list", { name: /Every version/ }).getByRole("button");
  await expect(versions).toHaveCount(16);
  await page.getByRole("button", { name: /The winner/ }).click();
  await expect(page.getByRole("button", { name: /The winner/ })).toHaveAttribute("aria-pressed", "true");
  await versions.first().click();
  await expect(page.getByText("Where it started")).toBeVisible();
  await page.getByRole("button", { name: "Play the race" }).click();
  await expect(page.getByRole("button", { name: "Start over" })).toBeVisible();
  await expect(page.getByText("Loading", { exact: true })).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("Main content is there")).toHaveCount(2);
  const patch = await page.request.get(
    (await page.getByRole("link", { name: "Open the patch" }).getAttribute("href"))!,
  );
  expect(await patch.text()).toContain("diff --git");
});

test("shows a verified fix with its patch, and moves between findings", async ({ page }) => {
  const { finding } = await findPaths(page);
  await page.goto(finding);
  await expect(page.getByText("Fix verified")).toBeVisible();
  await expect(page.getByRole("region", { name: "Patch" })).toContainText("propertyThatDoesNotExist?.xyz");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download patch" }).click();
  expect((await downloading).suggestedFilename()).toMatch(/\.patch$/);
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page.getByText("3 of 5")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("2 of 5")).toBeVisible();
});

test("keeps the chosen tab in the address, by keyboard too", async ({ page }) => {
  const { audit } = await findPaths(page);
  await page.goto(audit);
  await page.getByRole("tab", { name: /Findings/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/tab=proofs/);
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/tab=buttons/);
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/tab=pages/);
  await page.reload();
  await expect(page.getByRole("tab", { name: /Pages/ })).toHaveAttribute("aria-selected", "true");
});

test("lists what every button did, the broken ones first", async ({ page }) => {
  const { audit, site } = await findPaths(page);
  await page.goto(`${audit}?tab=buttons`);
  const rows = page.getByRole("tabpanel").getByRole("listitem");
  await expect(rows.first()).toContainText("Get started");
  await expect(rows.first()).toContainText("Does nothing");
  await expect(page.getByText("Pressed 4 buttons: 1 does nothing, 0 break.")).toBeVisible();
  // The Watch audit ran on a site nobody verified.
  await page.goto(site);
  await page.getByRole("link", { name: /Watch/ }).first().click();
  await page.getByRole("tab", { name: /Buttons/ }).click();
  await expect(page.getByText("Anneal found 2 buttons and pressed none.")).toBeVisible();
  await page.getByRole("link", { name: "Verify this site" }).click();
  await expect(page.getByRole("heading", { name: "Ownership" })).toBeVisible();
});

test("opens a site from the command palette", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Find a site or an action").fill("open the-internet");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /the-internet/ })).toBeVisible();
});

test("changes the re-check schedule and remembers it", async ({ page }) => {
  const { site } = await findPaths(page);
  await page.goto(`${site}?tab=settings`);
  await page.getByText("Every day", { exact: true }).click();
  await expect(page.getByLabel("Every day")).toBeChecked();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByLabel("Every day")).toBeChecked();
  await page.getByText("Off", { exact: true }).click();
  await page.getByRole("button", { name: "Show me how" }).click();
  await expect(page.getByRole("region", { name: "Meta tag" })).toContainText("anneal-verification");
});

test("hides controls from someone who only has the link", async ({ page }) => {
  const { site, audit } = await findPaths(page);
  await page.addInitScript(() => localStorage.setItem("anneal-client", "somebody-else-0123456789"));
  await page.goto(site);
  await expect(page.getByText("Only the browser that added it")).toBeVisible();
  await expect(page.getByRole("button", { name: /Start/ })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Settings" })).toHaveCount(0);
  await page.goto(audit);
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run it again" })).toHaveCount(0);
});

test("shows security findings to the owner and not to someone with the link", async ({ page }) => {
  const { audit } = await findPaths(page);
  await page.goto(audit);
  const leak = page.getByRole("link", { name: /Stripe secret key/ });
  await expect(leak).toContainText("only you can see this");
  const mine = parseInt(await page.locator("h1").innerText());
  await leak.click();
  await expect(page.getByText("Only you can see this")).toBeVisible();
  await expect(page.getByText("switch the old one off")).toBeVisible();
  const finding = page.url();

  await page.addInitScript(() => localStorage.setItem("anneal-client", "somebody-else-0123456789"));
  await page.goto(finding);
  await expect(page.getByRole("heading", { name: "This finding does not exist" })).toBeVisible();
  await page.goto(audit);
  await expect(page.getByRole("link", { name: /TypeError/ })).toBeVisible();
  await expect(leak).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /Proofs/ })).toHaveCount(0);
  // The number in the headline must not give it away either.
  expect(parseInt(await page.locator("h1").innerText())).toBe(mine - 1);
});

test("remembers the theme", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Use dark theme" }).first().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("keeps shared pages out of search engines, and only those", async ({ page }) => {
  const { audit, site, finding, run } = await findPaths(page);
  const tag = page.locator('meta[name="robots"][content="noindex"]');
  for (const path of [audit, site, finding, run]) {
    await page.goto(path);
    await expect(tag).toHaveCount(1);
  }
  await page.getByRole("link", { name: "Evolve", exact: true }).first().click();
  await expect(tag).toHaveCount(0);
});

test("does not vouch for a capsule somebody else sealed, or one that was edited", async ({ page }) => {
  const own = makeKeyPair();
  const sealed = seal(
    {
      version: 1,
      category: "open_admin",
      target: { origin: "https://app.test", sandboxId: "watch", finishedAt: 1 },
      finding: { summary: "/admin opens without signing in", markerField: "", maskedMarker: "", place: "" },
      replay: [{ act: "open", method: "GET", url: "https://app.test/admin", note: "" }],
      nonce: "n",
      issuedAt: 1,
    },
    own.secretKey,
  );
  await page.goto("/verify");
  await page.getByLabel("Capsule").fill(JSON.stringify(sealed));
  await expect(page.getByText("Not issued by Anneal.")).toBeVisible();
  sealed.capsule.finding.summary = "Nothing to see";
  await page.getByLabel("Capsule").fill(JSON.stringify(sealed));
  await expect(page.getByText("This capsule did not verify.")).toBeVisible();
});
