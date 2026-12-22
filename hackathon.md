# Anneal

- **Project:** Anneal
- **Event:** Build Break
- **What it does:** Anneal makes web apps evolve until they load faster. Give it a public GitHub repo and it breeds versions of the code on three cloud machines, opens each in a real browser, presses the buttons, destroys the ones that changed anything a visitor could notice, and lets the fast ones combine. The winner races the original on a new machine and is handed over as a patch. A second tool, the health check, finds dead buttons and broken pages on a live site.
- **Live app:** https://rapid-firefly-283.convex.site
- **Repo:** https://github.com/Timioni001/anneal
- **Frontend:** Convex static hosting
- **Convex deployment:** rapid-firefly-283
- **Components:** workflow, workpool, rate-limiter, static-hosting
- **Partner stack:** convex, firecrawl, daytona, sentry
- **Convex features:** queries with live updates, mutations, Node actions, durable workflows, scheduled functions, cron jobs, file storage, pagination, indexes
- **Auth:** none. Each browser holds a random id that controls the sites it added.
- **AI models:** Claude Opus 5.6 writes code changes in Evolve and patches in Heal, unless `ANTHROPIC_MODEL` names another Claude model. Finding problems uses fixed rules and no model.
- **Started:** 2026-12-22
- **Last updated:** 2026-12-22

## Partner evidence

- **Convex and Daytona in Evolve:** `convex/evolution.ts` is one durable workflow that breeds, judges and cools down across three Daytona machines at once, and streams the family tree to the page. `convex/node/evolving.ts` runs each machine: build, browser, tests, patch.
- **Convex:** `convex/pipeline.ts` runs each audit as a durable workflow and compares it with every earlier one. `convex/audits.ts` streams pages, buttons and findings to the interface while the audit runs. `convex/convex.config.ts` registers the components.
- **Firecrawl:** `convex/node/mapping.ts` maps the site and reads each page's title, links and forms, which decides what gets opened first.
- **Daytona:** `convex/node/sandbox.ts` starts a new sandbox for each phase. The browser runs there (`probe/`), and so does the copy of the repo that Heal patches and tests (`convex/node/healing.ts`).
- **Sentry:** `convex/node/grouping.ts` sends each error with a fingerprint and reads back which issue it joined. `convex/node/sentryApi.ts` can also read the owner's own production issues, so pages that failed for real visitors are opened first.

## Status

- **Watch** runs on the live services. On 2026-12-22 it audited Anneal's own site in about 30 seconds: Firecrawl mapped it, a Daytona sandbox opened the pages, pressed 2 buttons and finished the security check. It found no problems.
- **Heal** has passed its full pipeline test with local stand-ins for Firecrawl, Daytona, Sentry and Anthropic, a real browser and a real public site. It has not yet run against the live services.

## Log

### 2026-12-22

- `f14754c` Built the audit backend: Watch, Heal, daily re-checks and the public API.
- `265c735` Built the interface: home, live audit, finding, sites and settings.
- `94fc25e` Tested the interface at six screen sizes and for accessibility in both themes.
- `31cad15` Put it online with Convex static hosting.
- `c51b2a3` Anneal now presses buttons. A button counts as dead only when nothing happens twice on a fresh page and no code is attached to it. Everything a button tries to save is stopped. In the pipeline test, Heal found a dead button in its copy of a repo, fixed it and verified the fix. Pointed at Anneal's own interface, it reported no false alarms.
- Added a security check for verified owners: leaked keys, open files, private data, open admin pages, open APIs and readable sign-in cookies. It only reads, never stores a secret, and shows the result to the owner alone.
- `da79b07` First run against live services: Firecrawl mapped Anneal's own site and Sentry grouped a test error.
- Added a daily limit on tokens for patches across all users, because the site is public.
- `f90c463` First full Watch audit on the live services. Added `node/checkKeys`, which tries every service key and names what is wrong with it.
