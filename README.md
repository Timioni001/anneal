# Anneal

Your app rewrites itself until it loads faster.

Give Anneal a public GitHub repo. It breeds new versions of the app on cloud machines, opens each one in a real browser on a slow phone, presses the buttons, and destroys every version that changed anything a visitor could notice. The fast ones combine and go on. At the end the winner races the original on a new machine, and you get the times and a patch.

- **Evolve** needs only a repo that builds and starts without secret settings. Some changes are fixed recipes, such as shrinking images to the size they are shown at. Others are code written by Claude from what the browser measured. No repo at hand? There is an example shop to try.
- **Health check** needs only a URL. It opens a live site, finds buttons that do nothing and pages that break, and gives each problem a test. With a repo it also writes fixes and runs them against that test.

[API.md](API.md) lists the functions a client can call. [ARCHITECTURE.md](ARCHITECTURE.md) explains the pipeline and what each service is for.

## Set up

You need Node 22.

```sh
npm install
npx convex dev        # creates the backend and writes .env.local
npm run dev           # in a second terminal: the interface on http://localhost:5173
```

Set these on the Convex deployment, not in a local file, with `npx convex env set NAME`:

| Name                      | What it is                                                                    |
| ------------------------- | ----------------------------------------------------------------------------- |
| `FIRECRAWL_API_KEY`       | Firecrawl API key                                                             |
| `DAYTONA_API_KEY`         | Daytona API key that can write and delete snapshots and sandboxes             |
| `SENTRY_DSN`              | DSN of the Sentry project that receives findings                              |
| `SENTRY_AUTH_TOKEN`       | Sentry token with `org:read` and `event:read`                                 |
| `SENTRY_ORG`              | Slug of your Sentry org                                                       |
| `SENTRY_FINDINGS_PROJECT` | Slug of the project behind the DSN                                            |
| `ANTHROPIC_API_KEY`       | Anthropic API key. Claude writes code. Evolve works without it, Heal does not |

Optional: `ANTHROPIC_MODEL` picks another Claude model for patches. `DAYTONA_API_URL`, `FIRECRAWL_API_URL` and `SENTRY_API_URL` point at self-hosted versions. `HTTPS_PROXY` is used if your deployment can only reach the internet through a proxy.

Then run `npx convex run node/checkKeys:run`. It tries every key for real and says which one has a problem.

The first run on a new Daytona account builds a browser image. That takes a few minutes and happens once.

## Check that it works

```sh
npm run check:evolve                                    # the example shop
npm run check:evolve -- https://github.com/owner/repo
npm run check:audit -- https://example.com
npm run check:audit -- https://example.com https://github.com/owner/repo
```

`check:evolve` runs a whole evolution on your deployment and exits with 1 if the winner is not proved. `check:audit` runs a health check, or Heal when you add a repo, and exits with 1 if it fails.

## Tests

| Command                                             | What it covers                                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                          | URL safety, robots.txt, what may be pressed, grouping, scoring, diffs, and the Convex functions                                  |
| `npm run test:probe`                                | The browser probe, the judge that compares versions, button presses and repro tests, against a small broken site and a React app |
| `npm run test:pipeline -- evolve`                   | A whole evolution of the example shop on three local machines, with a stand-in for the model                                     |
| `npm run test:pipeline`                             | A whole Heal audit on a local Convex, with stand-ins for Firecrawl, Daytona, Sentry and Anthropic                                |
| `npm run test:ui`                                   | The interface at six screen sizes, plus accessibility checks                                                                     |
| `npm run lint`, `npm run typecheck`, `npm run knip` | Static checks                                                                                                                    |

`test:pipeline` checks Anneal's code. It does not check the four services. It runs repo commands on your machine and writes to `/opt/anneal`, so use a container.

`test:ui` needs a local backend with example data. With `npx convex dev` running, load it once:

```sh
npx convex import --replace-all tests/ui/fixture.zip
```

`--replace-all` deletes what the deployment holds. Only use it on a local one.

## Put it online

`npm run deploy` publishes the backend and the interface together, at `https://<deployment>.convex.site`. It uses the Convex static hosting component.

To host the interface somewhere else, run `npm run build` with `VITE_CONVEX_URL` set and serve `dist/`. Have the host answer unknown paths with `index.html` so shared links open.
