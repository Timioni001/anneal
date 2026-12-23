# Hackathon log

- **Project:** Anneal
- **Event:** Build Break
- **What it does:** Anneal opens your web app in a real browser, finds what it gives away, and seals each security finding into a signed file that anyone can check.
- **Live app:** https://rapid-firefly-283.convex.site
- **Repo:** https://github.com/Timioni001/anneal
- **Frontend:** Convex static hosting
- **Convex deployment:** https://rapid-firefly-283.convex.cloud
- **Components:** @convex-dev/workflow, @convex-dev/rate-limiter, @convex-dev/static-hosting
- **Partner stack:** convex, firecrawl, daytona, sentry
- **Convex features:** schema, indexes, queries, realtime queries, paginated queries, mutations, actions, scheduled functions, crons, file storage
- **Auth:** none
- **AI models:** claude-opus-5-6
- **Started:** 2026-12-22T14:58:54Z
- **Last updated:** 2026-12-23T11:13:41Z

## Partner evidence

- **Convex:** each audit is a durable workflow that streams its progress to the page, with daily re-checks, rate limits, stored screenshots and the hosted interface (`convex/pipeline.ts`, `convex/audits.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **Firecrawl:** maps the site and reads each page's title, links and forms, which decides what gets opened first (`convex/node/mapping.ts`)
- **Daytona:** every audit runs a real browser in a new sandbox that is deleted afterwards. Heal and Evolve also run repo code there and nowhere else (`convex/node/sandbox.ts`, `convex/node/probing.ts`, `convex/node/healing.ts`, `convex/node/evolving.ts`)
- **Sentry:** groups errors into findings. If an owner links their own project, pages that failed for real visitors are opened first (`convex/node/grouping.ts`, `convex/node/sentryApi.ts`)

## Try it

1. Open https://rapid-firefly-283.convex.site and enter `rapid-firefly-283.convex.site`. Anneal audits itself in under a minute, and you can watch each step arrive.
2. To run the security check, use a site of your own on `*.convex.site`. Add it, prove it is yours with a meta tag or a file, and audit it again.
3. Open **Proofs**, download one, and paste it at `/verify`. Then change one word and watch it fail.

The demo video is in `video/demo/demo.mp4` (2:03).

## The Proof Capsule

A screenshot of a security problem can be edited. A Proof Capsule holds one finding, with secrets masked and the steps to see it again, signed with ML-DSA-65 (FIPS 204, a post-quantum signature). The verifier checks it in the reader's own browser, against the key Anneal publishes.

The signature proves that Anneal issued the record and that nothing changed. It does not prove that the site still has the problem, so the capsule carries the steps to check that.

Code: `shared/proofCapsule.ts`, `shared/seal.ts`, `convex/node/sealing.ts`, `convex/capsules.ts`, `src/pages/verify.tsx`.

## What is live and what is not

- **Live:** audits, the security check for verified owners, Proof Capsules, the verifier, button presses and daily re-checks.
- **Needs a key that is not set yet:** Heal and Claude's rewrites in Evolve (Anthropic), the spoken briefing (ElevenLabs), the emailed report (Resend) and an extra scan (Cloudflare). The code is in the repo, and each stays off until its key is set.
- **Limited:** the current Daytona plan only reaches a list of hosts, such as `*.convex.site`. Audits of other sites stop and say why.
- **Written and unit tested, but no audit runs it:** checking whether one user can open another user's data (`shared/accessControl.ts`, `shared/accessRun.ts`).

Fixed rules decide every security finding. No model is involved.

## Log

### 2026-12-22 - a9503f5

Built the first version: map a site, open its pages in a sandboxed browser, group the errors, and check it again every day. Added the live interface, tested it at six screen sizes, and put it online with Convex static hosting. Convex features: schema, indexes, durable workflow, crons, file storage (`convex/pipeline.ts`, `convex/schema.ts`, `src/`).

### 2026-12-22 - 120edab

Anneal now presses buttons and reports the ones that break or do nothing, while anything they try to save is stopped. Added the security check for verified owners. It only reads and never stores a secret. Ran the first audit on the live services: Firecrawl mapped Anneal's own site and Daytona opened it (`probe/`, `shared/security.ts`, `convex/node/pressing.ts`).

### 2026-12-22 - 64019b3

Added Evolve. It breeds faster versions of a public repo on three Daytona machines, destroys any that behave differently, and races the winner against the original on a machine it has not used (`convex/evolution.ts`, `probe/judge.ts`, `shared/evolve.ts`).

### 2026-12-23 - 896def1

Added the Proof Capsule. Every confirmed security finding is sealed with ML-DSA-65 and shown on the audit, and a public page verifies it in the browser (`shared/seal.ts`, `convex/capsules.ts`, `src/pages/verify.tsx`).

### 2026-12-23 - 7288cbe

Made the security audit the main story and deployed it. Added optional ElevenLabs, Resend and Cloudflare features, which stay off without a key. Audits now say when the sandbox was blocked instead of blaming the site (`convex/node/voice.ts`, `convex/node/email.ts`, `convex/node/scan.ts`).

### 2026-12-23 - bbe7cbd

Recorded the demo video from the real interface. On a test shop with planted mistakes, Anneal found five problems and scored it 14. After the fixes it scored 100. The test Anneal wrote for the leaked key failed on the broken shop and passed on the fixed one. The recording ran locally with stand-ins for Firecrawl, Daytona and Sentry (`video/demo/report.md`).

### 2026-12-23 - working tree

Audited the live app again on the real Firecrawl and Daytona services: two pages, 40 seconds, no problems found, score 100.
