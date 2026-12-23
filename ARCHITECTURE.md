# Architecture

Anneal does two jobs. **Evolve** improves an app by breeding versions of its code. The **health check** (Watch and Heal) finds what is broken on a live site, and, once the owner is verified, what it gives away. Each security finding is sealed into a **proof capsule** (see below). They share the sandboxes, the button presser and the interface.

# Evolve

```
browser ── startRun ── workflow (one run at a time, the rest wait in line)
                         ├─ prepare   3 Daytona machines: clone, install, own tests
                         ├─ measure   the original, twice, on every machine
                         ├─ 5 generations, all machines at once
                         │    ├─ breed     pick a parent and a partner        convex/evolution.ts
                         │    ├─ mutate    change the code                    probe/mutate.ts, convex/node/rewriting.ts
                         │    ├─ evaluate  build, start, judge, own tests     probe/judge.ts
                         │    └─ settle    keep, keep for now, drop, destroy  shared/evolve.ts
                         └─ prove     a new machine: original, winner, winner, original
```

**The method** is simulated annealing on several islands. Each machine holds one version and tries a change on it. A faster version always stays. A slower one may stay while the run is hot, with a chance that falls with the temperature, because the way to a better version can lead through a worse one. The temperature halves every generation and is zero in the last. Every second generation, and in the last one, a machine that fell behind moves to the best version.

**A version is a patch** against the original commit, images included (`git diff --binary`). Combining two versions is a three-way git merge of their patches. So any version can be rebuilt on any machine, and the winner is something you can apply yourself.

**The changes.** Five are recipes and cost nothing: shrink images to twice their shown size, load images further down later, defer scripts, show text before its font, load the main image first. A rewrite asks Claude for one change, and gives it the measurements, the heaviest files, the source and what was tried before. It is told to be bold while the run is hot and careful when it is cold.

**The judge** first looks at what a version does, then at how fast it is.

- _The same app:_ title, text, links, status codes, browser errors, what each button does, and a picture of the page compared in 12-pixel blocks. The original is looked at twice first, and whatever differs between those looks, such as a clock, is not held against anyone. A version that differs is destroyed, however fast it is. So is one that does not build or fails the app's own tests.
- _Faster:_ first paint, main content (LCP), time blocked by scripts, and bytes, on an emulated slow phone (4 times slower processor, 1.6 Mbit/s, 150 ms delay) with an empty cache. The median of three loads counts. The four are combined as weighted log ratios (0.2, 0.45, 0.15, 0.2) against the original **on the same machine**, because no two machines are equally fast.
- _Really faster:_ a gain has to be larger than 1% and larger than the difference between the two looks at the original.

**The proof.** The search picks the best of many noisy results, which flatters the winner. So it is measured again on a machine it has not run on, in the order original, winner, winner, original, with five loads of each page every time. Those are the numbers shown. "Won 95 of 100" compares every load of the winner with every load of the original.

**What it does not do.** It cannot run apps that need secrets or a database. It opens three pages and presses twelve buttons on each, so something it did not look at can still have changed. It evolves loading speed and nothing else.

**Limits.** One run at a time, 3 per browser and 3 an hour in total after a burst of 8. A run may use 120,000 model tokens. Machines are deleted when their part ends, again when the run ends, and by the same cleanup job as below. A run that takes longer than 75 minutes is stopped, so it cannot block the line.

# Health check

```
browser ── Convex queries and mutations ── workflow (one per audit)
                                             ├─ mapping    Firecrawl, and your Sentry if linked
                                             ├─ probing    Daytona sandbox + Playwright
                                             ├─ grouping   Sentry
                                             ├─ healing    Daytona sandbox + Anthropic (Heal only)
                                             └─ finish     score, comparison with earlier audits
```

| Folder         | Holds                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `convex/`      | Schema, public API and the workflow. Runs in the Convex runtime.                                |
| `convex/node/` | The phases that talk to other services. Runs in Node.                                           |
| `shared/`      | Types, limits and rules with no side effects. Used by the backend, the probe and the interface. |
| `probe/`       | Programs that run inside the sandbox. `npm run embed` bundles them into `shared/generated/`.    |
| `src/`         | The interface.                                                                                  |

## The pipeline

1. **Map.** The URL is checked and opened once. Firecrawl lists the site's URLs and extracts titles, navigation links and forms. Anneal keeps 40 pages: those with errors in your Sentry first, then the home page, the main navigation, pages with forms, and the rest.
2. **Probe.** One sandbox opens each page in Chromium, one a second. It records uncaught errors, console errors, failed requests, missing files, insecure content and slow loads, and takes a screenshot. It then checks up to 20 linked pages that were not opened. Each page is saved as soon as it is done, so the interface fills in live.
3. **Press.** Still in that sandbox, and only if the owner verified the site. See [Pressing buttons](#pressing-buttons). On other sites the buttons are listed and not pressed.
4. **Group.** Every error goes to Sentry with a fingerprint made of the site, the category, the address and the message without its numbers and ids. Anneal reads back which issue each error landed in, and makes one finding per issue.
5. **Heal.** The repo is cloned, installed, tested and started. If the live site is not verified, its buttons are pressed in this copy, on the pages that open there without a problem. For each of the five worst findings:
   1. The repro test runs against the local copy. If it passes there, the finding is marked "not reproduced".
   2. The model gets the bug, the stack trace and the relevant source files, and returns a diff and a regression test.
   3. The diff is checked. It may not touch tests, manifests, lockfiles, CI or `.env` files.
   4. The regression test has to fail on the unpatched code.
   5. The patch is applied and the app restarted. The repro test, the regression test and the repo's own tests all have to pass.
   6. If anything fails, the patch is reverted and the model sees why. After three attempts the last patch is kept and marked unverified.
6. **Finish.** The score starts at 100 and loses 25 for each critical finding, 12 for high, 5 for medium and 2 for low. Findings are compared with every bug the site has had. A bug counts as fixed only when an audit opens its page again and does not see it. If the bug is behind a button, every button on that page has to be pressed again.

If the repo already fails its own tests, a patch cannot be marked verified, because nothing would show that it broke something. It is marked "patched" instead.

If Heal cannot start the app, the audit still finishes with its Watch results and says why Heal stopped.

## Pressing buttons

Each control gets one of these results, by fixed rules and without a model:

| Result    | Meaning                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------ |
| `works`   | The page changed, or it opened, copied, scrolled, asked or requested something                         |
| `held`    | It tried to save or send, and Anneal stopped it                                                        |
| `breaks`  | An error was thrown or a request failed, twice in a row                                                |
| `dead`    | Nothing happened, twice in a row, and no code is attached to the control or anything around it         |
| `quiet`   | Nothing visible happened, but code is attached. Shown, and not reported as a problem                   |
| `skipped` | Off, already selected, part of a form, covered, waiting for text, or named like delete, pay or log out |
| `listed`  | Found on a site nobody has verified, so not pressed                                                    |

What keeps false alarms out:

- Every problem has to happen again on a freshly opened page.
- "No code attached" is checked in the page: listeners, inline handlers, and the props React, Vue and others leave on an element. If the page listens for all clicks in one place, Anneal cannot tell, so it stays quiet.
- Parts of the page that change by themselves, such as clocks, do not count as an answer. Neither do analytics calls.
- After a request was held back, later errors are ignored, because Anneal caused them.
- If the page crashed while loading, its silent buttons are a symptom and are not reported.
- The same button in the same place on many pages is pressed once.

Writes are stopped in the browser: every HTTP method but GET, HEAD and OPTIONS, and every message on a WebSocket. Convex is the exception, because it reads over a socket: its messages say whether they subscribe or write, so subscriptions pass and mutations and actions do not. A site that changes data on a plain GET from a button is not covered. That is why pressing needs the owner's consent.

## Security check

Runs only when the owner is verified (`secure` in `probe/config.ts`). The rules are in `shared/security.ts`, and the requests in `probe/security.ts`.

| Finding         | How it is decided                                                                                                                 | Severity         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Leaked secret   | A script, page or API answer of the site holds a key in a known format. Public keys and samples do not count                      | critical         |
| Open file       | `/.env`, `/.env.local`, `/.env.production` or `/.git/config` opens and has the right content                                      | critical         |
| Private data    | An answer sent without signing in holds a password field, or three or more people's email with a phone number, address or similar | critical or high |
| Open admin page | `/admin` or a mapped admin page shows controls and does not ask who you are                                                       | high             |
| Open API        | A same-origin answer allows any origin together with cookies                                                                      | high             |
| Readable cookie | A sign-in cookie is set without `HttpOnly`                                                                                        | medium           |

- **It only reads.** Mostly it looks at what the pages already receive. Its own requests are at most 13 plain GETs and page loads, one a second, and robots.txt applies. It guesses no password and sends no payload.
- **Secrets are never stored.** A finding holds the fixed start of a key and its last four characters, or the names of fields. The repro test finds the key again by its format and prints only the file's address.
- **Only the owner sees the result.** Audit pages can be shared, so `listFindings`, `getFinding`, `getRegressions` and `getPatchDownloadUrl` return security findings only to the `clientId` that added the site. Counts and scores exist twice (`ownerView` on the audit), the public log does not mention them, and the JSON report leaves them out.
- **Fixed means checked again.** A security problem closes only when a later audit completed the whole check.

It does not log in, test for injection, or read answers that arrive over a Convex WebSocket.

## Why each service is here

- **Convex** runs the audit as a durable workflow, so a crash or deploy in the middle does not lose it. Its queries push every step to the interface. It also stores screenshots and patches and runs the daily re-checks.
- **Firecrawl** finds pages that no link on the home page leads to, and says which ones have forms. That decides where the 40 page visits go.
- **Daytona** is the only place where a stranger's code or page runs. Each audit gets a new sandbox that is deleted afterwards.
- **Sentry** decides which errors are the same bug. In Heal it also supplies your real visitors' errors and stack traces, if you link your project. Faults in Anneal itself are reported there too, tagged `anneal_backend`.
- **Anthropic** writes the patches. One audit may use 120,000 tokens and everyone together 300,000 a day, because the site is public and one account pays. Its answers are treated as untrusted: they are checked, run in the sandbox and never pushed anywhere.

## Proof capsules

The security check runs on the live site from the probe's sandbox, and only when the owner is verified. A finding needs an answer from the site that shows it: a key in a script, private data in a response, a cookie scripts can read, a file or admin page that opened. After grouping, `convex/node/grouping.ts` turns each one into a **Proof Capsule** and seals it. If sealing fails, the finding stays and the audit goes on.

```
grouping ── buildSecurityCapsule ── sealing.sealFinding ── capsules table
 (shared/securityCapsule.ts)        (ML-DSA-65, key in the backend)
```

- **The capsule** (`shared/proofCapsule.ts`) is the finding reduced to a masked, repeatable record: category, target, a masked marker and the steps to see it again. It never holds a raw secret, and a safety net refuses to seal one that does.
- **The seal** (`shared/seal.ts`) is an ML-DSA-65 (FIPS 204) signature over the capsule's canonical bytes. Anneal's one signing key is generated on first use and stored in `sealKeys`; only internal functions read the secret half, and it never reaches the sandbox.
- **Verifying** is the same code in the browser (`src/pages/verify.tsx`). The signature alone only shows that the capsule is unchanged, because anyone can sign with a key of their own. So the page also compares the key with `capsules.publishedKey`, and says so when it could not.
- **Reading** a capsule takes its digest, which is part of the link. `capsules.forAudit` lists them to the owner only.

`shared/accessControl.ts` and `shared/accessRun.ts` hold the logic for testing whether one account can read another's data. No audit runs it yet: it needs a way to sign in as two users.

## Sponsor touchpoints

- **Cloudflare URL Scanner** (`convex/node/scan.ts`) asks for an unlisted scan of the site and links it on the report. If it fails the audit goes on.
- **ElevenLabs** (`convex/node/voice.ts`) speaks the briefing (counts and categories only) and stores the audio in Convex.
- **Resend** (`convex/node/email.ts`) emails the report with a verify link per capsule. Links always point at this deployment.

Each is off until its key is set. Emails and briefings are limited per browser and in total.

## Safety

- **Private networks.** Only http and https URLs that resolve to public addresses are opened. In the sandbox all browser traffic goes through a small proxy that resolves each host, checks the address and connects to that same address. This covers redirects, images and scripts, and DNS answers that change. When `HTTPS_PROXY` is set, that proxy resolves the name again, so it has to block private addresses too.
- **Read-only.** During Watch and while pressing, requests other than GET, HEAD and OPTIONS are blocked in the browser. Forms are never submitted, and links that look like "log out" or "delete" are not followed.
- **robots.txt** is obeyed for every page.
- **Ownership.** Until you prove a site is yours with a meta tag or `/.well-known/anneal.txt`, no live button is pressed and Heal only tests the local copy. After that Watch presses buttons, and Heal also runs the repro tests on the live site. Repro tests that press a button hold back writes too.
- **Repos** must be public and on github.com. The remote is removed after cloning, so nothing can be pushed.
- **Sandboxes** are deleted when their phase ends and again when the audit ends. A job every 30 minutes removes any that were missed, and Daytona deletes them after 45 minutes regardless.
- **Secrets.** Linked Sentry tokens are kept in a separate table that no public function reads. Service keys only exist as Convex environment variables. Neither is sent to the sandbox. The proof-capsule signing key lives in `sealKeys`, read only by internal functions, and a capsule carries a masked marker, never a raw secret.
- **Who can do what.** There are no accounts. Each browser has a random id that works like a password for the sites it added. Anyone with an audit's link can read it, including stack traces and patches.

## Limits

| Limit              | Value                                            | Why                                             |
| ------------------ | ------------------------------------------------ | ----------------------------------------------- |
| Pages per audit    | 40                                               | Keeps the visit small for the site being tested |
| Page opens         | 1 a second                                       | Same                                            |
| Buttons per audit  | 120, and 40 on one page                          | Fits in the probe time                          |
| Probe time         | 10 minutes                                       | Fits in one Convex action                       |
| Heal time          | 20 minutes                                       | Shared by all findings                          |
| Findings healed    | 5, with 3 attempts each                          | Bounds cost                                     |
| Model tokens       | 120,000 per audit or run, 300,000 a day in total | Bounds cost. Cached input is not counted.       |
| Audits per browser | Bursts of 4 Watch or 2 Heal, then 6 or 3 an hour | Stops one visitor using everything              |
| Audits in total    | Bursts of 20, then 60 an hour                    | Caps spending                                   |

The values are in `shared/types.ts` and `convex/limits.ts`.
