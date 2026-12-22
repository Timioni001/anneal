import { useEffect } from "react";

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title === "Anneal" ? "Anneal: find what breaks, ship a tested fix" : `${title} | Anneal`;
  }, [title]);
}
