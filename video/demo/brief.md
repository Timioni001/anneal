# Brief: Anneal demo video

**Event:** Build Break, week 2 (closes Sunday Dec 27, 2026, 11:59 PM PT). The event site, its full text for agents, its repo and its skill say nothing about a demo video, so there is no length limit to follow. A submission needs a live URL and a public GitHub repo. Length used: 2:00 to 2:45.

**What it does:** Anneal opens your web app in a real browser, finds what it gives away, and seals each security finding into a signed file that anyone can check.

**Who it is for:** People who ship web apps and have to show a client, a developer or an auditor what is wrong. It removes "take my word for it": a screenshot can be edited, a sealed finding cannot be edited without it showing.

**Main flow:** Enter the address, let the audit run, read the findings, download a proof, paste it into the verifier.
**Payoff:** "Verified. Anneal issued this and nothing changed." Then one word is edited and the same page rejects it.

**Other features shown, by value**
1. Run it again after a fix: 14 becomes 100, and the five problems are listed as fixed.
2. Each finding explains how to see it, what to do next, and comes with a test.
3. It presses the buttons and reports the ones that do nothing.

**The technical fact:** Findings are signed with ML-DSA-65, a post-quantum signature, and checked in the visitor's own browser against the key Anneal publishes. On screen: the seal type in the verifier, the edit that breaks it, and Anneal's generated test failing on the broken shop and passing on the fixed one in a plain terminal.

## Not in the video

- **Heal and Claude's rewrites in Evolve:** no Anthropic key is set. The repo's test harness has scripted model answers, and showing those would be faking it.
- **Spoken briefing, emailed report, Cloudflare scan:** their keys are not set on the deployment.
- **Audits of most custom domains on the live site:** Daytona's lower tiers only reach a list of hosts.
- **Broken access control checks:** tested logic only. No audit runs them.
- **The Activity tab and "Open in Sentry":** while filming locally they name services that had stand-ins.
- **Evolve:** works without a model, but it is a different product story and would split the video.
- **The GitHub repo link:** the repo is still private (404 to visitors).
