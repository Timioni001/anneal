/** Two halves of a cracked ingot, one still hot. */
export const Logo = ({ className = "size-7" }: { className?: string }) => (
  <svg viewBox="0 0 32 32" aria-hidden className={className}>
    <path d="M15 4 3 28h13.6l-3.4-6.4 2.6-3.8-4.6-2.7z" fill="currentColor" />
    <path d="M17 4 29 28h-8.6l-2.8-6 2.7-4-5-2.6 1.7-4.6z" className="fill-high-fill" />
  </svg>
);
