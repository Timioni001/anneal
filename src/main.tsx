import { ConvexProvider, ConvexReactClient } from "convex/react";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Route, Switch, useLocation } from "wouter";
import { Boundary, Missing } from "./components/boundary";
import { Shell } from "./components/shell";
import { Loading } from "./components/ui";
import Home from "./pages/home";
import "./styles.css";

const Check = lazy(() => import("./pages/check"));
const Evolve = lazy(() => import("./pages/evolve"));
const Evolution = lazy(() => import("./pages/evolution"));
const Audit = lazy(() => import("./pages/audit"));
const Finding = lazy(() => import("./pages/finding"));
const Sites = lazy(() => import("./pages/sites"));
const Site = lazy(() => import("./pages/site"));
const Verify = lazy(() => import("./pages/verify"));

function Pages() {
  const [path] = useLocation();
  return (
    <Boundary key={path}>
      <Suspense fallback={<Loading label="Loading the page" />}>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/check" component={Check} />
          <Route path="/evolve" component={Evolve} />
          <Route path="/verify" component={Verify} />
          <Route path="/e/:slug">{({ slug }) => <Evolution slug={slug} />}</Route>
          <Route path="/sites" component={Sites} />
          <Route path="/s/:siteId">{({ siteId }) => <Site siteId={siteId} />}</Route>
          <Route path="/a/:slug">{({ slug }) => <Audit slug={slug} />}</Route>
          <Route path="/a/:slug/f/:findingId">
            {({ slug, findingId }) => <Finding slug={slug} findingId={findingId} />}
          </Route>
          <Route>
            <Missing title="This page does not exist">The address may be mistyped, or the page has moved.</Missing>
          </Route>
        </Switch>
      </Suspense>
    </Boundary>
  );
}

const url = import.meta.env.VITE_CONVEX_URL;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {url ? (
      <ConvexProvider client={new ConvexReactClient(url)}>
        <Shell>
          <Pages />
        </Shell>
      </ConvexProvider>
    ) : (
      <main className="shell flex min-h-svh flex-col items-start justify-center gap-4">
        <h1 className="text-title">Anneal has no backend yet</h1>
        <p className="max-w-prose text-ink-2">
          Run <code className="font-mono">npx convex dev</code> in the project folder, then restart this server. That
          creates the backend and saves its address in <code className="font-mono">.env.local</code>.
        </p>
      </main>
    )}
  </StrictMode>,
);
