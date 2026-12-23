import { useEffect } from "react";
import { useLocation } from "wouter";

/** Audits, findings, sites and runs are shared by link. They can hold stack traces, so search engines must skip them. */
const UNLISTED = /^\/(a|s|e)\//;

export function useTitle(title: string): void {
  const [path] = useLocation();
  useEffect(() => {
    document.title = title === "Anneal" ? "Anneal: a security audit you can check yourself" : `${title} | Anneal`;
  }, [title]);
  // Not every host serves robots.txt. Convex's does not, so the page says it too.
  useEffect(() => {
    if (!UNLISTED.test(path)) return;
    const tag = Object.assign(document.createElement("meta"), { name: "robots", content: "noindex" });
    document.head.append(tag);
    return () => tag.remove();
  }, [path]);
}
