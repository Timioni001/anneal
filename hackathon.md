# Anneal

- **Project:** Anneal
- **Event:** Build Break
- **What it does:** Your AI says it's done. Anneal presses every button to check. It opens a web app in a real browser, finds what breaks and what does nothing, proves each problem with a test, and tests a fix before showing it.
- **Live app:** https://rapid-firefly-283.convex.site
- **Repo:** https://github.com/Timioni001/anneal
- **Frontend:** Convex static hosting
- **Convex deployment:** rapid-firefly-283
- **Components:** workflow, workpool, rate-limiter, static-hosting
- **Partner stack:** convex, firecrawl, daytona, sentry, assemblyai
- **Convex features:** queries with live updates, mutations, Node actions, durable workflows, scheduled functions, cron jobs, file storage, pagination, indexes
- **Auth:** none. Each browser holds a random id that controls the sites it added.
- **AI models:** AssemblyAI's LLM Gateway writes the patches in Heal, with Claude Opus 5.5 unless `ASSEMBLYAI_MODEL` names another. Finding problems uses fixed rules and no model.
- **Started:** 2026-12-22
- **Last updated:** 2026-12-22

## Partner evidence

- **Convex:** `convex/pipeline.ts` runs each audit as a durable workflow and compares it with every earlier one. `convex/audits.ts` streams pages, buttons and findings to the interface while the audit runs. `convex/convex.config.ts` registers the components.
- **Firecrawl:** `convex/node/mapping.ts` maps the site and reads each page's title, links and forms, which decides what gets opened first.
- **Daytona:** `convex/node/sandbox.ts` starts a new sandbox for each phase. The browser runs there (`probe/`), and so does the copy of the repo that Heal patches and tests (`convex/node/healing.ts`).
- **Sentry:** `convex/node/grouping.ts` sends each error with a fingerprint and reads back which issue it joined. `convex/node/sentryApi.ts` can also read the owner's own production issues, so pages that failed for real visitors are opened first.
- **AssemblyAI:** `convex/node/llm.ts` asks the LLM Gateway for each patch as strict JSON, sends test failures back in the same conversation, and counts tokens against a budget per audit.

## Status

The full pipeline has been run with local stand-ins for Firecrawl, Daytona, Sentry and AssemblyAI, a real browser and a real public site. It has not yet run against the live services, because their keys are not set on the deployment.

## Log

### 2026-12-22

- `f14754c` Built the audit backend: Watch, Heal, daily re-checks and the public API.
- `265c735` Built the interface: home, live audit, finding, sites and settings.
- `94fc25e` Tested the interface at six screen sizes and for accessibility in both themes.
- `31cad15` Put it online with Convex static hosting.
- `c51b2a3` Anneal now presses buttons. A button counts as dead only when nothing happens twice on a fresh page and no code is attached to it. Everything a button tries to save is stopped. In the pipeline test, Heal found a dead button in its copy of a repo, fixed it and verified the fix. Pointed at Anneal's own interface, it reported no false alarms.
- Added a security check for verified owners: leaked keys, open files, private data, open admin pages, open APIs and readable sign-in cookies. It only reads, never stores a secret, and shows the result to the owner alone.
- Moved patch writing to AssemblyAI's LLM Gateway.
