# Architecture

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
3. **Group.** Every error goes to Sentry with a fingerprint made of the site, the category, the address and the message without its numbers and ids. Anneal reads back which issue each error landed in, and makes one finding per issue.
4. **Heal.** The repo is cloned, installed, tested and started. For each of the five worst findings:
   1. The repro test runs against the local copy. If it passes there, the finding is marked "not reproduced".
   2. The model gets the bug, the stack trace and the relevant source files, and returns a diff and a regression test.
   3. The diff is checked. It may not touch tests, manifests, lockfiles, CI or `.env` files.
   4. The regression test has to fail on the unpatched code.
   5. The patch is applied and the app restarted. The repro test, the regression test and the repo's own tests all have to pass.
   6. If anything fails, the patch is reverted and the model sees why. After three attempts the last patch is kept and marked unverified.
5. **Finish.** The score starts at 100 and loses 25 for each critical finding, 12 for high, 5 for medium and 2 for low. Findings are compared with every bug the site has had. A bug counts as fixed only when an audit opens its page again and does not see it.

If the repo already fails its own tests, a patch cannot be marked verified, because nothing would show that it broke something. It is marked "patched" instead.

If Heal cannot start the app, the audit still finishes with its Watch results and says why Heal stopped.

## Why each service is here

- **Convex** runs the audit as a durable workflow, so a crash or deploy in the middle does not lose it. Its queries push every step to the interface. It also stores screenshots and patches and runs the daily re-checks.
- **Firecrawl** finds pages that no link on the home page leads to, and says which ones have forms. That decides where the 40 page visits go.
- **Daytona** is the only place where a stranger's code or page runs. Each audit gets a new sandbox that is deleted afterwards.
- **Sentry** decides which errors are the same bug. In Heal it also supplies your real visitors' errors and stack traces, if you link your project. Faults in Anneal itself are reported there too, tagged `anneal_backend`.
- **Anthropic** writes the patches. Its answers are treated as untrusted: they are checked, run in the sandbox and never pushed anywhere.

## Safety

- **Private networks.** Only http and https URLs that resolve to public addresses are opened. In the sandbox all browser traffic goes through a small proxy that resolves each host, checks the address and connects to that same address. This covers redirects, images and scripts, and DNS answers that change. When `HTTPS_PROXY` is set, that proxy resolves the name again, so it has to block private addresses too.
- **Read-only.** During Watch, requests other than GET, HEAD and OPTIONS are blocked in the browser. Forms are never submitted, and links that look like "log out" or "delete" are not followed.
- **robots.txt** is obeyed for every page.
- **Ownership.** Until you prove a site is yours with a meta tag or `/.well-known/anneal.txt`, Heal only tests the local copy. After that it also runs the repro tests on the live site.
- **Repos** must be public and on github.com. The remote is removed after cloning, so nothing can be pushed.
- **Sandboxes** are deleted when their phase ends and again when the audit ends. A job every 30 minutes removes any that were missed, and Daytona deletes them after 45 minutes regardless.
- **Secrets.** Linked Sentry tokens are kept in a separate table that no public function reads. Service keys only exist as Convex environment variables. Neither is sent to the sandbox.
- **Who can do what.** There are no accounts. Each browser has a random id that works like a password for the sites it added. Anyone with an audit's link can read it, including stack traces and patches.

## Limits

| Limit              | Value                                            | Why                                             |
| ------------------ | ------------------------------------------------ | ----------------------------------------------- |
| Pages per audit    | 40                                               | Keeps the visit small for the site being tested |
| Page opens         | 1 a second                                       | Same                                            |
| Probe time         | 10 minutes                                       | Fits in one Convex action                       |
| Heal time          | 20 minutes                                       | Shared by all findings                          |
| Findings healed    | 5, with 3 attempts each                          | Bounds cost                                     |
| Model tokens       | 250,000 per audit                                | Bounds cost. Cached input is not counted.       |
| Audits per browser | Bursts of 4 Watch or 2 Heal, then 6 or 3 an hour | Stops one visitor using everything              |
| Audits in total    | Bursts of 20, then 60 an hour                    | Caps spending                                   |

The values are in `shared/types.ts` and `convex/limits.ts`.
