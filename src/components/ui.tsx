import { Check, Copy, LoaderCircle } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Link } from "wouter";
import type { Severity } from "@shared/types";
import { SEVERITY_LABEL } from "@/lib/format";

export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");

const BUTTON = {
  primary: "bg-ink text-on-ink hover:bg-ink-hover",
  secondary: "border border-line-2 bg-card text-ink hover:border-ink",
  ghost: "text-ink hover:bg-bg-2",
  light: "bg-night-ink text-night hover:bg-night-muted",
  glass: "border border-night-line bg-night/70 text-night-ink hover:border-night-muted",
} as const;
type Variant = keyof typeof BUTTON;
const buttonClass = (variant: Variant, className?: string) =>
  cx(
    "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-[0.9375rem] font-medium whitespace-nowrap transition duration-200 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    BUTTON[variant],
    className,
  );

export function Button({
  variant = "secondary",
  busy = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      aria-busy={busy}
      className={buttonClass(variant, className)}
    >
      {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = "secondary",
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: ReactNode;
}) {
  const classes = buttonClass(variant, className);
  return /^https?:/.test(href) ? (
    <a href={href} target="_blank" rel="noreferrer" className={classes}>
      {children}
    </a>
  ) : (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}

export const Card = ({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
}) => (
  <section {...rest} className={cx("rounded-lg border border-line bg-card p-5 shadow-1 sm:p-6", className)}>
    {children}
  </section>
);

export const Skeleton = ({ className }: { className: string }) => (
  <div aria-hidden className={cx("animate-pulse-soft rounded-md bg-bg-2", className)} />
);
export const Loading = ({ label }: { label: string }) => (
  <p role="status" className="sr-only">
    {label}
  </p>
);

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-2 p-6 sm:p-8">
      <h3 className="text-heading">{title}</h3>
      <div className="max-w-prose text-ink-2">{children}</div>
      {action}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; error?: string | null }) {
  const id = useId();
  const described = cx(Boolean(hint) && `${id}-hint`, Boolean(error) && `${id}-error`) || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <input
        {...rest}
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={described}
        className="h-12 w-full min-w-0 rounded-full border border-field bg-card px-5 text-base text-ink transition-colors placeholder:text-ink-3 hover:border-ink focus-visible:border-ink aria-invalid:border-critical"
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink-2">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-critical">
          {error}
        </p>
      )}
    </div>
  );
}

/** One choice out of a few, as native radio buttons. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className={cx("inline-flex rounded-full border border-line bg-bg-2 p-1", className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className="relative inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-full px-5 whitespace-nowrap text-[0.9375rem] font-medium text-ink-2 transition-colors hover:text-ink has-checked:bg-ink has-checked:text-on-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="absolute inset-0 cursor-pointer appearance-none rounded-full outline-none"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
}: {
  label: string;
  value: T;
  tabs: readonly { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const move = (event: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const index = tabs.findIndex((tab) => tab.value === value);
    const next = step
      ? (index + step + tabs.length) % tabs.length
      : event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : null;
    if (next === null) return;
    event.preventDefault();
    onChange(tabs[next]!.value);
    list.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  };
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      onKeyDown={move}
      className="-mx-1 flex gap-1 overflow-x-auto p-1 [scrollbar-width:none]"
    >
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          id={`tab-${tab.value}`}
          aria-selected={tab.value === value}
          aria-controls="tab-panel"
          tabIndex={tab.value === value ? 0 : -1}
          onClick={() => onChange(tab.value)}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[0.9375rem] font-medium text-ink-2 transition-colors hover:text-ink aria-selected:bg-ink aria-selected:text-on-ink"
        >
          {tab.label}
          {tab.count !== undefined && <span className="font-mono text-xs tabular-nums">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
export const TabPanel = ({ tab, children }: { tab: string; children: ReactNode }) => (
  <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="mt-4">
    {children}
  </div>
);

const SEVERITY: Record<Severity, { text: string; fill: string }> = {
  critical: { text: "text-critical", fill: "bg-critical-fill" },
  high: { text: "text-high", fill: "bg-high-fill" },
  medium: { text: "text-medium", fill: "bg-medium-fill" },
  low: { text: "text-low", fill: "bg-low-fill" },
};
/** Severity as temperature: the hotter the bar, the worse the bug. The word is always there too. */
export function SeverityTag({ severity }: { severity: Severity }) {
  const steps = { critical: 4, high: 3, medium: 2, low: 1 }[severity];
  return (
    <span className={cx("inline-flex items-center gap-2 text-sm font-medium", SEVERITY[severity].text)}>
      <span aria-hidden className="flex items-end gap-0.5">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cx("w-1 rounded-full", step <= steps ? SEVERITY[severity].fill : "bg-line-2")}
            style={{ height: 4 + step * 2 }}
          />
        ))}
      </span>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    copied,
    (text) => {
      const failed = () =>
        void import("sonner").then(({ toast }) =>
          toast.error("Your browser blocked copying. Select the text and copy it yourself."),
        );
      if (!navigator.clipboard) return failed();
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1800);
      }, failed);
    },
  ];
}
export function CopyButton({
  text,
  label,
  variant = "secondary",
  className,
}: {
  text: string;
  label: string;
  variant?: Variant;
  className?: string;
}) {
  const [copied, copy] = useCopy();
  const Icon = copied ? Check : Copy;
  return (
    <Button variant={variant} className={className} onClick={() => copy(text)}>
      <Icon aria-hidden className="size-4" />
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}

/** A code panel. Long lines scroll inside it, never the page. */
function Code({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="max-h-[32rem] overflow-auto rounded-md border border-line bg-bg font-mono text-[0.8125rem] leading-6"
    >
      <pre className="w-max min-w-full py-4">{children}</pre>
    </div>
  );
}
export const PlainCode = ({ label, text }: { label: string; text: string }) => (
  <Code label={label}>
    <code className="block px-4">{text}</code>
  </Code>
);
export function Diff({ text }: { text: string }) {
  return (
    <Code label="Patch">
      <code className="block">
        {text
          .trimEnd()
          .split("\n")
          .map((line, index) => {
            const meta = /^(diff |index |new file|deleted file|--- |\+\+\+ )/.test(line);
            const kind = meta
              ? "meta"
              : line.startsWith("+")
                ? "add"
                : line.startsWith("-")
                  ? "del"
                  : line.startsWith("@@")
                    ? "hunk"
                    : "same";
            return (
              <span
                key={index}
                className={cx(
                  "block border-l-2 px-4",
                  kind === "add" && "border-steel-fill bg-add",
                  kind === "del" && "border-high-fill bg-del",
                  (kind === "same" || kind === "meta" || kind === "hunk") && "border-transparent",
                  (kind === "meta" || kind === "hunk") && "text-ink-3",
                )}
              >
                {line || " "}
              </span>
            );
          })}
      </code>
    </Code>
  );
}
