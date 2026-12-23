# Anneal

- **Project:** Anneal
- **Event:** Build Break
- **What it does:** Anneal opens your web app in a real browser and looks for what it gives away: leaked keys, private data sent before sign-in, cookies scripts can read, open files, open admin pages and APIs any website can read. The security check runs only after you prove the site is yours, and it only reads. Each security finding is sealed into a **Proof Capsule**, a file signed with a post-quantum signature, so whoever you hand it to can check in their own browser that Anneal issued it and nothing changed. Anneal also finds buttons that do nothing and pages that break, writes and tests fixes for them (Heal), and breeds faster versions of an app (Evolve).
- **Live app:** https://rapid-firefly-283.convex.site
- **Repo:** https://github.com/Timioni001/anneal
- **Frontend:** Convex static hosting
- **Convex deployment:** rapid-firefly-283
- **Components:** workflow, workpool, rate-limiter, static-hosting
- **Partner stack:** convex, daytona, firecrawl, sentry, cloudflare, elevenlabs, resend, anthropic
- **Convex features:** queries with live updates, mutations, Node actions, durable workflows, scheduled functions, cron jobs, file storage, pagination, indexes
- **Auth:** none. Each browser holds a random id that controls the sites it added. Security findings and their capsules are shown only to the browser that added the site.
- **AI models:** Claude Opus 5.6 writes code changes in Evolve and patches in Heal, unless `ANTHROPIC_MODEL` names another Claude model. Finding and confirming security problems uses fixed rules and no model. ElevenLabs speaks the audit briefing.
- **Started:** 2026-12-22
- **Last updated:** 2026-12-23

## The Proof Capsule

A security report is easy to edit and hard to check. A capsule holds one finding with its secrets masked and the steps to see it again, signed with **ML-DSA-65 (FIPS 204)**. Paste it on `/verify` and the page checks the signature in your browser and compares the key with the one Anneal publishes. A changed capsule fails, and so does one sealed with somebody else's key.

What the signature proves is that Anneal issued the record and that it is unchanged. It does not prove the site still has the problem. The steps in the capsule are there to check that.

- `shared/seal.ts` signs and verifies. The same code runs in the backend and in the browser.
- `shared/proofCapsule.ts` defines the capsule and the exact bytes that are signed.
- `convex/node/sealing.ts` makes the signing key on first use and seals findings. `convex/capsules.ts` stores them. No public function returns the secret key.
- `src/pages/verify.tsx` is the verifier.

## What it does not do yet

- It does not test sign-in, or whether one user can open another user's data. The logic for that second check is written and unit tested (`shared/accessControl.ts`, `shared/accessRun.ts`), but no audit runs it.

## Partner evidence

- **Convex:** `convex/pipeline.ts` runs each audit as one durable workflow (map → probe → group → seal) and compares it with every earlier run. `convex/audits.ts` streams pages, buttons and findings live. `convex/capsules.ts` + `convex/schema.ts` store the signing key and sealed capsules; file storage holds the spoken briefing. `convex/convex.config.ts` registers the components.
- **Daytona:** `convex/node/sandbox.ts` starts a fresh sandbox per phase, always deleted at the end. The browser (`probe/`) and the copy of the repo that Heal patches and tests (`convex/node/healing.ts`) run there. The security check runs from the same sandbox, against sites whose owner is verified.
- **Firecrawl:** `convex/node/mapping.ts` maps the site and reads each page's title, links and forms, which decides what gets opened first.
- **Sentry:** `convex/node/grouping.ts` sends each error with a fingerprint and reads back which issue it joined; `convex/node/sentryApi.ts` can also read the owner's own production issues so real-visitor failures are opened first.
- **Cloudflare:** `convex/node/scan.ts` submits the target to Cloudflare URL Scanner during recon as an unlisted scan, linked on the report.
- **ElevenLabs:** `convex/node/voice.ts` speaks a security briefing (counts and categories only, never a secret) and stores the audio in Convex for the owner to play.
- **Resend:** `convex/node/email.ts` emails the owner the report with a verify link for each proof capsule.
- **Anthropic (Claude):** `convex/node/rewriting.ts` and `convex/node/healing.ts` write code changes and patches.

Cloudflare, ElevenLabs, Resend and Anthropic each need their key on the deployment. Without it that feature is off.
