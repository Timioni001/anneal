# Anneal

Anneal finds where your web app breaks under real use, proves it, and ships a fix that has been tested before you see it.

- **Watch** needs only a URL. It maps the site, opens up to 40 pages in a real browser and reports what breaks. Every finding has steps, a screenshot and a Playwright test that fails while the bug exists.
- **Heal** also needs a public GitHub repo. It runs the repo in a sandbox, reproduces each bug there, writes a patch and marks it verified only when the bug's test passes and the repo's own tests still do.

[API.md](API.md) lists the functions a client can call. [ARCHITECTURE.md](ARCHITECTURE.md) explains the pipeline and what each service is for.

## Set up

You need Node 22.

```sh
npm install
npx convex dev        # creates the backend and writes .env.local
npm run dev           # in a second terminal: the interface on http://localhost:5173
```

Set these on the Convex deployment, not in a local file, with `npx convex env set NAME`:

| Name                      | What it is                                                 |
| ------------------------- | ---------------------------------------------------------- |
| `FIRECRAWL_API_KEY`       | Firecrawl API key                                          |
| `DAYTONA_API_KEY`         | Daytona API key, allowed to create snapshots and sandboxes |
| `SENTRY_DSN`              | DSN of the Sentry project that receives findings           |
| `SENTRY_AUTH_TOKEN`       | Sentry token with `org:read` and `event:read`              |
| `SENTRY_ORG`              | Slug of your Sentry org                                    |
| `SENTRY_FINDINGS_PROJECT` | Slug of the project behind the DSN                         |
| `ANTHROPIC_API_KEY`       | Anthropic API key, needed for Heal                         |
| `ANTHROPIC_MODEL`         | Name of the model that writes patches                      |

Optional: `DAYTONA_API_URL`, `FIRECRAWL_API_URL` and `SENTRY_API_URL` point at self-hosted versions. `HTTPS_PROXY` is used if your deployment can only reach the internet through a proxy.

The first audit on a new Daytona account builds a browser image. That takes a few minutes and happens once.

## Check that it works

```sh
npm run check:audit -- https://example.com
npm run check:audit -- https://example.com https://github.com/owner/repo
```

This runs a real audit on your deployment and prints each step and finding. With a repo it runs Heal. It exits with 1 if the audit fails.

## Tests

| Command                                             | What it covers                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm test`                                          | URL safety, robots.txt, grouping, scoring, diffs, and the Convex functions                        |
| `npm run test:probe`                                | The browser probe and the repro tests, against a small broken site                                |
| `npm run test:pipeline`                             | A whole Heal audit on a local Convex, with stand-ins for Firecrawl, Daytona, Sentry and Anthropic |
| `npm run test:ui`                                   | The interface at six screen sizes, plus accessibility checks                                      |
| `npm run lint`, `npm run typecheck`, `npm run knip` | Static checks                                                                                     |

`test:pipeline` checks Anneal's code. It does not check the four services. It runs repo commands on your machine and writes to `/opt/anneal`, so use a container.

`test:ui` needs a local backend with example data. With `npx convex dev` running, load it once:

```sh
npx convex import --replace-all tests/ui/fixture.zip
```

`--replace-all` deletes what the deployment holds. Only use it on a local one.

## Put it online

`npm run deploy` publishes the backend and the interface together, at `https://<deployment>.convex.site`. It uses the Convex static hosting component.

To host the interface somewhere else, run `npm run build` with `VITE_CONVEX_URL` set and serve `dist/`. Have the host answer unknown paths with `index.html` so shared links open.
