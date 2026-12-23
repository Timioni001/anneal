import { useMutation, useQuery } from "convex/react";
import { Command } from "cmdk";
import { BadgeCheck, Globe, HeartPulse, LayoutGrid, Link2, Play, ShieldCheck, SunMoon, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { clientId, errorMessage } from "@/lib/client";
import { hostOf } from "@/lib/format";
import { toggleTheme } from "@/lib/theme";

function Item({ onSelect, children, value }: { onSelect: () => void; children: ReactNode; value: string }) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-sm px-3 text-[0.9375rem] text-ink data-[selected=true]:bg-bg-2 [&>svg]:size-4 [&>svg]:text-ink-3"
    >
      {children}
    </Command.Item>
  );
}

export default function Palette({ onClose }: { onClose: () => void }) {
  const [, navigate] = useLocation();
  const sites = useQuery(api.sites.listSites, { clientId: clientId() }) ?? [];
  const startAudit = useMutation(api.audits.startAudit);
  const go = (to: string) => () => {
    onClose();
    navigate(to);
  };
  const run = (siteId: Id<"sites">) => () => {
    onClose();
    startAudit({ siteId, clientId: clientId(), mode: "watch" }).then(
      ({ shareSlug }) => navigate(`/a/${shareSlug}`),
      (error: unknown) => toast.error(errorMessage(error)),
    );
  };
  const group =
    "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-sm [&_[cmdk-group-heading]]:text-ink-3";
  return (
    <Command.Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      label="Search and commands"
      overlayClassName="fixed inset-0 z-40 bg-night/50"
      contentClassName="fixed top-[max(1rem,12svh)] left-1/2 z-50 w-[min(36rem,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-card shadow-2"
    >
      <Command.Input
        placeholder="Find a site or an action"
        className="h-14 w-full border-b border-line bg-transparent px-5 text-base text-ink outline-none placeholder:text-ink-3"
      />
      <Command.List className="max-h-[min(24rem,55svh)] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-ink-2">
          Nothing matches. Try the name of a site.
        </Command.Empty>
        <Command.Group heading="Go to" className={group}>
          <Item value="security audit home new" onSelect={go("/")}>
            <ShieldCheck aria-hidden /> Security audit
          </Item>
          <Item value="verify proof capsule" onSelect={go("/verify")}>
            <BadgeCheck aria-hidden /> Verify a proof
          </Item>
          <Item value="evolve an app faster" onSelect={go("/evolve")}>
            <Zap aria-hidden /> Evolve an app
          </Item>
          <Item value="health check broken buttons" onSelect={go("/check")}>
            <HeartPulse aria-hidden /> Health check
          </Item>
          <Item value="my sites" onSelect={go("/sites")}>
            <LayoutGrid aria-hidden /> My sites
          </Item>
          {sites.map((site) => (
            <Item key={site._id} value={`open ${site.url}`} onSelect={go(`/s/${site._id}`)}>
              <Globe aria-hidden /> <span className="truncate">{hostOf(site.url)}</span>
            </Item>
          ))}
        </Command.Group>
        <Command.Group heading="Do" className={group}>
          {sites.map((site) => (
            <Item key={site._id} value={`audit watch ${site.url}`} onSelect={run(site._id)}>
              <Play aria-hidden /> <span className="truncate">Start a Watch audit of {hostOf(site.url)}</span>
            </Item>
          ))}
          <Item
            value="copy link share page"
            onSelect={() => {
              onClose();
              navigator.clipboard?.writeText(location.href).then(
                () => toast.success("Link copied"),
                () => toast.error("Your browser blocked copying. Copy the address from the address bar."),
              );
            }}
          >
            <Link2 aria-hidden /> Copy link to this page
          </Item>
          <Item value="theme dark light" onSelect={() => toggleTheme()}>
            <SunMoon aria-hidden /> Switch between light and dark
          </Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
