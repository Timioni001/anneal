# Anneal

- **Project:** Anneal
- **Event:** Build Break
- **What it does:** Anneal is a cyber auditor that issues proof you can check for yourself. Give it an app whose owner is verified and it attacks a **sandboxed copy**, never the live site, the way an attacker would: it looks for broken access control, leaked secrets, exposed private data, open admin pages and open CORS. Nothing is called a finding unless Anneal actually broke in and can repeat it. Every confirmed break-in is sealed into a **Proof Capsule** — a post-quantum–signed, offline-verifiable, replayable record — so anyone can confirm, without trusting Anneal and without re-running the attack, that Anneal issued it and nothing changed. It also still **evolves** an app's code for speed and **heals** a live site's broken buttons and pages.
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

## The invented tech: the Proof Capsule

A security tool's hardest problem is trust: why believe its report? Anneal's answer is a record you can verify yourself.

Each confirmed break-in is sealed into a **Proof Capsule**: the finding reduced to a masked, repeatable record (never a raw secret), signed with **ML-DSA-65 (FIPS 204)**, a post-quantum signature. The secret key lives only in the backend and never touches the sandbox that runs the attack or the capsule itself. Anyone can drop a capsule on the public `/verify` page and confirm, in their own browser, offline, with no account, that Anneal issued it and that not one byte changed — and read the steps to repeat the break-in. We found tools that "prove" a bug by changing another user's data, but none that seal findings into a quantum-safe, offline-verifiable, replayable capsule.

- `shared/seal.ts` — ML-DSA-65 signing and verifying (isomorphic: the same code seals in the backend and verifies in the browser).
- `shared/proofCapsule.ts` — the capsule, its canonical bytes, and a safety net that refuses to seal a capsule that still holds a raw value.
- `convex/node/sealing.ts` — generates Anneal's one signing key on first use and seals findings; `convex/capsules.ts` stores and serves them.
- `src/pages/verify.tsx` — the public, offline verifier.

## How it compares to Artex

Artex is an open-source multi-agent autonomous-pentest framework that runs tools against **live** targets and reports trust-me logs; it was abused for real intrusions and pulled. Anneal is built the opposite way:

- It attacks a **sealed sandbox copy**, never the live site or any third-party target.
- It runs **only** on apps whose owner is verified.
- Its proof is a **quantum-sealed, offline-verifiable capsule**, not logs you have to trust.

## Partner evidence

- **Convex:** `convex/pipeline.ts` runs each audit as one durable workflow (map → probe → group → seal) and compares it with every earlier run. `convex/audits.ts` streams pages, buttons and findings live. `convex/capsules.ts` + `convex/schema.ts` store the signing key and sealed capsules; file storage holds the spoken briefing. `convex/convex.config.ts` registers the components.
- **Daytona:** `convex/node/sandbox.ts` starts a fresh sandbox per phase, always deleted at the end. The browser (`probe/`) and the copy of the repo that Heal patches and tests (`convex/node/healing.ts`) run there. The security probe only runs against a sandboxed copy of an owner-verified app.
- **Firecrawl:** `convex/node/mapping.ts` maps the site and reads each page's title, links and forms, which decides what gets opened first.
- **Sentry:** `convex/node/grouping.ts` sends each error with a fingerprint and reads back which issue it joined; `convex/node/sentryApi.ts` can also read the owner's own production issues so real-visitor failures are opened first.
- **Cloudflare:** `convex/node/scan.ts` submits the target to Cloudflare URL Scanner during recon for an independent second opinion, linked on the report.
- **ElevenLabs:** `convex/node/voice.ts` speaks a security briefing (counts and categories only, never a secret) and stores the audio in Convex for the owner to play.
- **Resend:** `convex/node/email.ts` emails the owner the report with a verify link for each proof capsule.
- **Anthropic (Claude):** `convex/node/rewriting.ts` and `convex/node/healing.ts` write code changes and patches.

## Proof the trust core works

- 270 unit and Convex tests, 20 probe tests. `shared/seal.ts`, `shared/proofCapsule.ts`, `shared/securityCapsule.ts`, `shared/accessControl.ts` and `shared/accessRun.ts` are covered directly.
- The `/verify` page was driven in a real browser: a genuine capsule verifies; a one-byte change to the signature is rejected.
- The ElevenLabs, Resend and Cloudflare request shapes were run against the live APIs.
