import { BadgeCheck, Command, LayoutGrid, Moon, Search, ShieldCheck, Sun, Zap } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { toggleTheme, useTheme } from "@/lib/theme";
import { Logo } from "./logo";
import { cx } from "./ui";

const Palette = lazy(() => import("./palette"));
const Toaster = lazy(() => import("sonner").then((module) => ({ default: module.Toaster })));

const onAudit = (path: string) => path === "/" || path === "/check" || path.startsWith("/a/");
const onVerify = (path: string) => path === "/verify";
const onEvolve = (path: string) => path === "/evolve" || path.startsWith("/e/");
const onSites = (path: string) => path === "/sites" || path.startsWith("/s/");

function ThemeSwitch({ className }: { className: string }) {
  const theme = useTheme();
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button
      type="button"
      onClick={(event) => toggleTheme(event.currentTarget)}
      aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
      className={className}
    >
      <Icon aria-hidden className="size-5" />
    </button>
  );
}

/** Sends focus and scroll to the top of a new page. The back button keeps its old position. */
function useRouteFocus(): void {
  const [path] = useLocation();
  const previous = useRef(path);
  const popped = useRef(false);
  useEffect(() => {
    const onPop = () => (popped.current = true);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    if (previous.current === path) return;
    previous.current = path;
    if (!popped.current) scrollTo(0, 0);
    popped.current = false;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [path]);
}

export function Shell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  useRouteFocus();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((now) => !now);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const top =
    "inline-flex min-h-11 items-center rounded-full px-4 text-[0.9375rem] font-medium text-ink-2 transition-colors hover:text-ink aria-[current=page]:text-ink";
  const round =
    "grid size-11 place-items-center rounded-full text-ink-2 transition-colors hover:bg-bg-2 hover:text-ink";
  const bottom =
    "grid h-12 w-14 place-items-center rounded-full text-night-muted transition-colors hover:text-night-ink aria-[current=page]:bg-night-ink aria-[current=page]:text-night";
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-ink px-5 py-3 text-on-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-transparent bg-bg/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="shell flex h-16 items-center gap-2">
          <Link
            href="/"
            className="-ml-1 inline-flex min-h-11 items-center gap-2 rounded-full px-1 font-display text-xl font-semibold tracking-tight"
          >
            <Logo />
            Anneal
          </Link>
          <nav aria-label="Main" className="ml-4 hidden md:flex">
            <Link href="/" className={top} aria-current={onAudit(path) ? "page" : undefined}>
              Audit
            </Link>
            <Link href="/verify" className={top} aria-current={onVerify(path) ? "page" : undefined}>
              Verify
            </Link>
            <Link href="/evolve" className={top} aria-current={onEvolve(path) ? "page" : undefined}>
              Evolve
            </Link>
            <Link href="/sites" className={top} aria-current={onSites(path) ? "page" : undefined}>
              My sites
            </Link>
          </nav>
          <div className="ml-auto hidden items-center gap-1 md:flex">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-card px-4 text-sm text-ink-2 transition-colors hover:border-line-2 hover:text-ink"
            >
              <Search aria-hidden className="size-4" />
              Search
              <kbd className="ml-4 inline-flex items-center gap-0.5 font-mono text-xs text-ink-3">
                <Command aria-hidden className="size-3" />K
              </kbd>
            </button>
            <ThemeSwitch className={round} />
          </div>
          <span className="ml-auto md:hidden">
            <ThemeSwitch className={round} />
          </span>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="min-h-[70svh] pb-32 md:pb-20">
        {children}
      </main>

      <nav
        aria-label="Main"
        className="on-night fixed bottom-[calc(0.875rem+env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 gap-1 rounded-full border border-night-line bg-night p-1.5 shadow-2 md:hidden"
      >
        <Link href="/" className={bottom} aria-label="Audit" aria-current={onAudit(path) ? "page" : undefined}>
          <ShieldCheck aria-hidden className="size-5" />
        </Link>
        <Link href="/verify" className={bottom} aria-label="Verify" aria-current={onVerify(path) ? "page" : undefined}>
          <BadgeCheck aria-hidden className="size-5" />
        </Link>
        <Link href="/evolve" className={bottom} aria-label="Evolve" aria-current={onEvolve(path) ? "page" : undefined}>
          <Zap aria-hidden className="size-5" />
        </Link>
        <Link href="/sites" className={bottom} aria-label="My sites" aria-current={onSites(path) ? "page" : undefined}>
          <LayoutGrid aria-hidden className="size-5" />
        </Link>
        <button type="button" onClick={() => setOpen(true)} className={cx(bottom)} aria-label="Search">
          <Search aria-hidden className="size-5" />
        </button>
      </nav>
      <Suspense>{open && <Palette onClose={() => setOpen(false)} />}</Suspense>
      <Suspense>
        <Toaster theme={theme} position="top-center" offset={76} mobileOffset={76} />
      </Suspense>
    </>
  );
}
