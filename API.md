# API

Call these with any Convex client. Types come from `convex/_generated/api`.

`clientId` is a random string of 20 to 64 letters, digits, `-` or `_` that you create once per browser and keep. It is what allows changes to a site, so treat it like a password. No function returns it.

Errors meant for people are thrown as `ConvexError` with `data: { code, message }`. Codes: `bad_url`, `bad_repo`, `bad_client`, `bad_sentry`, `bad_email`, `not_yours`, `no_repo`, `not_found`, `rate_limited`, `gone`, `elevenlabs`, `resend`.

## Mutations

| Function                    | Arguments                                                       | Returns                                                                                                        |
| --------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `sites.createSite`          | `url`, `repoUrl?`, `clientId`                                   | Site id. The same origin and client return the same site, and update its repo if one is given.                 |
| `audits.startAudit`         | `siteId`, `mode: "watch" \| "heal"`, `clientId`                 | `{ auditId, shareSlug }`. If the site has an audit running, returns that one.                                  |
| `sites.setRecheck`          | `siteId`, `schedule: "off" \| "daily"`, `clientId`              | `null`                                                                                                         |
| `sites.requestVerification` | `siteId`, `clientId`                                            | `{ token, metaTag, fileUrl, fileContents }`. Publish either the tag or the file.                               |
| `sites.checkVerification`   | `siteId`, `clientId`                                            | `null`. The result arrives in `verificationStatus` on `getSite`.                                               |
| `sites.linkSentry`          | `siteId`, `clientId`, `sentry: { org, project, token } \| null` | `null`. Passing `null` unlinks and deletes the token.                                                          |
| `evolution.startRun`        | `clientId`, `repo?`                                             | `{ shareSlug }`. Without `repo` it evolves the example shop. If this client has a run going, returns that one. |

## Queries

All of them update live when you subscribe.

| Function                 | Arguments                                              | Returns                                                                      |
| ------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `audits.getAudit`        | `auditId?` or `shareSlug?`, `clientId?`                | The audit, or `null`                                                         |
| `audits.listSteps`       | `auditId`, `order?: "asc" \| "desc"`, `paginationOpts` | A page of log lines in time order                                            |
| `audits.listRoutes`      | `auditId`                                              | Up to 40 pages in the order they are opened                                  |
| `audits.listControls`    | `auditId`                                              | Up to 120 buttons and other controls, with the `outcome` of pressing each    |
| `audits.listFindings`    | `auditId`, `clientId?`                                 | Up to 100 findings, worst first, without traces or patches                   |
| `audits.getFinding`      | `findingId`, `clientId?`                               | One finding with evidence, screenshot URL, tests, trace and patch, or `null` |
| `audits.listAudits`      | `siteId`, `limit?` (30, at most 100), `clientId?`      | The site's audits, newest first                                              |
| `audits.getRegressions`  | `siteId`, `clientId?`                                  | Up to 100 bugs with `state: "open" \| "fixed" \| "reappeared"`               |
| `sites.getSite`          | `siteId`, `clientId?`                                  | The site, or `null`. `canManage` says whether this client may change it.     |
| `sites.listSites`        | `clientId`                                             | Sites this client added, newest first                                        |
| `evolution.getRun`       | `shareSlug`                                            | `{ run, versions, waiting }`, or `null`. `waiting` is its place in line      |
| `evolution.listRunSteps` | `runId`                                                | Log lines, newest first                                                      |
| `evolution.listRuns`     | `clientId`                                             | Runs this client started, newest first                                       |
| `capsules.byDigest`      | `digest`                                               | One sealed proof capsule, for the verify page. Public by design, or `null`   |
| `capsules.forAudit`      | `auditId`, `clientId?`                                 | The audit's sealed capsules. Owner only; anyone else gets `[]`               |
| `capsules.publishedKey`  | —                                                      | Anneal's published signing key `{ publicKey, alg }`, or `null`               |
| `sponsors.available`     | none                                                   | `{ email, voice }`: which extras have a key on this deployment               |
| `sponsors.voice`         | `auditId`, `clientId?`                                 | The spoken briefing `{ url, script }`, owner only, or `null`                 |
| `sponsors.scan`          | `auditId`                                              | The Cloudflare URL Scanner result link `{ resultUrl }`, or `null`            |

Security findings are private. Pass the `clientId` that added the site to get them, and the counts and score that include them. Without it they are left out as if they did not exist. The report never holds them.

## Actions

| Function                      | Arguments                   | Returns                                                                              |
| ----------------------------- | --------------------------- | ------------------------------------------------------------------------------------ |
| `reports.getPatchDownloadUrl` | `findingId`, `clientId?`    | A URL for the patch file, or `null`                                                  |
| `reports.getAuditReport`      | `auditId`                   | The audit with its pages, controls, findings and steps in one object                 |
| `node.voice.generate`         | `auditId`, `clientId`       | Speaks the audit briefing with ElevenLabs and stores it. Owner only                  |
| `node.email.emailReport`      | `auditId`, `to`, `clientId` | Emails the report and a verify link per capsule, with Resend. Owner only. `{ sent }` |

## Values

- **Audit status:** `queued`, `mapping`, `probing`, `grouping`, `healing`, `done`, `failed`. A failed audit explains itself in `error`.
- **Severity:** `critical`, `high`, `medium`, `low`.
- **Category:** `crash`, `network`, `broken_link`, `broken_asset`, `slow`, `mixed_content`, `api_error`, `dead_button`.
- **Capsule category** (the sealed security proofs): `broken_access_control`, `token_forgery`, `secrets_exposure`, `data_exposure`, `open_admin`, `open_cors`.
- **Control outcome:** `works`, `held`, `breaks`, `dead`, `quiet`, `skipped`, `listed`. [ARCHITECTURE.md](ARCHITECTURE.md#pressing-buttons) explains them.
- **Heal status:** `pending` (not attempted), `reproduced`, `not_reproduced`, `patched` (the bug is gone but the fix is not verified), `verified`, `failed`. `healNote` says why.

## Example

```ts
const siteId = await client.mutation(api.sites.createSite, { url: "https://example.com", clientId });
const { auditId, shareSlug } = await client.mutation(api.audits.startAudit, { siteId, mode: "watch", clientId });

const audit = useQuery(api.audits.getAudit, { shareSlug, clientId });
const findings = useQuery(api.audits.listFindings, { auditId, clientId });
```
