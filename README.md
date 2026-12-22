# Anneal

Your AI says it's done. Anneal presses every button to check.

Anneal tests web apps built with AI. It opens your app in a real browser, presses the buttons, and finds the ones that do nothing and the pages that break. Every problem comes with a test you can run.

A button that does nothing throws no error, so error tracking has nothing to report and you hear about it from a visitor. Anneal finds it first. Fixed rules decide what is broken. An AI model only writes the fixes.

- **Watch** needs only a URL. It maps the site, opens up to 40 pages in a real browser and reports what breaks. Once you verify that the site is yours, it also presses every button, and stops anything a button tries to save or send, and checks for leaked secret keys, open files, private data and admin pages with no sign-in. Only you can see those results. Every finding has steps, a screenshot and a Playwright test that fails while the bug exists.
- **Heal** also needs a public GitHub repo. It runs the repo in a sandbox, presses the buttons there if the live site is not verified, reproduces each bug, writes a patch and marks it verified only when the bug's test passes and the repo's own tests still do.

[API.md](API.md) lists the functions a client can call. [ARCHITECTURE.md](ARCHITECTURE.md) explains the pipeline and what each service is for.

## Set up

You need Node 22.

```sh
npm install
npx convex dev        # creates the backend and writes .env.local
npm run dev           # in a second terminal: the interface on http://localhost:5173
```

Set these on the Convex deployment, not in a local file, with `npx convex env set NAME`:

| Name                      | What it is                                                          |
| ------------------------- | ------------------------------------------------------------------- |
| `FIRECRAWL_API_KEY`       | Firecrawl API key                                                   |
| `DAYTONA_API_KEY`         | Daytona API key that can write and delete snapshots and sandboxes   |
| `SENTRY_DSN`              | DSN of the Sentry project that receives findings                    |
| `SENTRY_AUTH_TOKEN`       | Sentry token with `org:read` and `event:read`                       |
| `SENTRY_ORG`              | Slug of your Sentry org                                             |
| `SENTRY_FINDINGS_PROJECT` | Slug of the project behind the DSN                                  |
| `ASSEMBLYAI_API_KEY`      | AssemblyAI key. Its LLM Gateway writes the patches, needed for Heal |

Optional: `ASSEMBLYAI_MODEL` picks another LLM Gateway model for patches. `DAYTONA_API_URL`, `FIRECRAWL_API_URL` and `SENTRY_API_URL` point at self-hosted versions. `HTTPS_PROXY` is used if your deployment can only reach the internet through a proxy.

Then run `npx convex run node/checkKeys:run`. It tries every key for real and says which one has a problem.

The first audit on a new Daytona account builds a browser image. That takes a few minutes and happens once.

## Check that it works

```sh
npm run check:audit -- https://example.com
npm run check:audit -- https://example.com https://github.com/owner/repo
```

This runs a real audit on your deployment and prints each step and finding. With a repo it runs Heal. It exits with 1 if the audit fails.

## Tests

| Command                                             | What it covers                                                                                     |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `npm test`                                          | URL safety, robots.txt, what may be pressed, grouping, scoring, diffs, and the Convex functions    |
| `npm run test:probe`                                | The browser probe, button presses and repro tests, against a small broken site and a React app     |
| `npm run test:pipeline`                             | A whole Heal audit on a local Convex, with stand-ins for Firecrawl, Daytona, Sentry and AssemblyAI |
| `npm run test:ui`                                   | The interface at six screen sizes, plus accessibility checks                                       |
| `npm run lint`, `npm run typecheck`, `npm run knip` | Static checks                                                                                      |

`test:pipeline` checks Anneal's code. It does not check the four services. It runs repo commands on your machine and writes to `/opt/anneal`, so use a container.

`test:ui` needs a local backend with example data. With `npx convex dev` running, load it once:

```sh
npx convex import --replace-all tests/ui/fixture.zip
```

`--replace-all` deletes what the deployment holds. Only use it on a local one.

## Put it online

`npm run deploy` publishes the backend and the interface together, at `https://<deployment>.convex.site`. It uses the Convex static hosting component.

To host the interface somewhere else, run `npm run build` with `VITE_CONVEX_URL` set and serve `dist/`. Have the host answer unknown paths with `index.html` so shared links open.
