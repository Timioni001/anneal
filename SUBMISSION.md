# Build Break submission: Anneal

Week 2. The form accepts edits until Monday, December 28, 12:00 AM PT.

## Form answers

**App name**

```text
Anneal
```

**One-line summary**

```text
Anneal opens your web app in a real browser, finds what it gives away, and seals each finding into a signed proof anyone can check.
```

**Live URL**

```text
https://rapid-firefly-283.convex.site
```

**Public GitHub repo**

```text
https://github.com/Timioni001/anneal
```

**App image:** `video/demo/app-image.png` (1920x1080, 0.4 MB)

**Demo video link:** upload `video/demo/demo.mp4` (2:03, limit 3:00) and paste its link

**Built with:** tick Convex, Firecrawl, Daytona and Sentry. Leave the rest empty.

**X handle, LinkedIn, teammate:** optional

## Before you submit

- [ ] Make the GitHub repo public
- [ ] Get this work onto `main`, the branch judges open first
- [ ] Upload the video as Unlisted or Public, and open its link in a private window
- [ ] Open the live URL and the repo in a private window

## Video upload text

**Title**

```text
Anneal: a security audit you can check yourself
```

**Description**

```text
Anneal opens your web app in a real browser and looks for what it gives away: leaked keys, private data, open files and open admin pages. Each security finding is sealed into a signed file. Anyone can paste it into the verifier and check that Anneal issued it and nothing changed.

Try it: https://rapid-firefly-283.convex.site
Code: https://github.com/Timioni001/anneal

Built for Build Break with Convex, Firecrawl, Daytona and Sentry.
The site in the video is a test shop with invented data, and the recording ran on a local copy of Anneal.
Voice: elevenlabs.io
```

## Longer description

**Problem.** When someone reports a security problem, you usually get a screenshot. It can be edited, and you have to take their word for it.

**What Anneal does.** Enter an address. Anneal maps the site, opens its pages in a sandboxed browser and reports what is broken. Once you prove the site is yours, it also presses the buttons and looks for leaked keys, private data, open files and open admin pages. It only reads, and it stops anything a button tries to save.

**What is different.** Each security finding becomes a Proof Capsule, signed with ML-DSA-65, a post-quantum signature. The reader's own browser checks it. Change one word and it fails.

**How the partners are used**

| Partner   | Job                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| Convex    | Runs every audit as a durable workflow, streams it live, stores the results, re-checks sites daily and hosts the interface |
| Firecrawl | Finds the pages and decides which to open first                                                                            |
| Daytona   | Runs the browser in a new sandbox for every audit                                                                          |
| Sentry    | Groups errors into findings                                                                                                |

## Post for X or LinkedIn

```text
Security reports usually arrive as a screenshot. You have to take someone's word for it.

Anneal audits your web app and seals each security finding into a signed file. Paste it in and your own browser checks it. Change one word and it fails.

Built for Build Break with Convex, Firecrawl, Daytona and Sentry.

https://rapid-firefly-283.convex.site
```

## If a judge asks

- **Is AI deciding what counts as a problem?** No. Fixed rules decide.
- **What does a proof prove?** That Anneal issued it and nothing changed. The steps inside let you check whether the problem is still there.
- **Can I audit any site?** Sites on `*.convex.site` work now. The current Daytona plan blocks most other hosts, and the audit says so when that happens.
- **What is switched off?** Heal, the spoken briefing, emailed reports and the Cloudflare scan. Their keys are not set.
