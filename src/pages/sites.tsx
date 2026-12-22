import { useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { api } from "@convex/_generated/api";
import { SiteCard } from "@/components/site-card";
import { Empty, LinkButton, Loading, Skeleton } from "@/components/ui";
import { clientId } from "@/lib/client";
import { useTitle } from "@/lib/use-title";

export default function Sites() {
  useTitle("My sites");
  const sites = useQuery(api.sites.listSites, { clientId: clientId() });
  return (
    <div className="shell pt-8 sm:pt-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-title">My sites</h1>
          <p className="mt-2 text-ink-2">Sites you added in this browser. They are not tied to an account.</p>
        </div>
        <LinkButton href="/check" variant="primary">
          <Plus aria-hidden className="size-4" /> Audit a new site
        </LinkButton>
      </div>
      {sites === undefined ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Loading label="Loading your sites" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48 rounded-lg" />
          ))}
        </div>
      ) : sites.length === 0 ? (
        <Empty title="No sites yet">
          Sites show up here after their first audit, with their score and history. Start with the URL of something you
          run.
        </Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sites.map((site) => (
            <li key={site._id}>
              <SiteCard site={site} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
