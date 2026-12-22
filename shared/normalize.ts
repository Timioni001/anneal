/** Removes the parts of an error message that change between visits. */
export function normalizeMessage(message: string): string {
  return message
    .replace(/^(Uncaught\s+)?(\(in promise\)\s+)?/i, "")
    .replace(/\bhttps?:\/\/[^\s"'<>)]+/gi, "<url>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b[0-9a-f]{12,}\b/gi, "<hash>")
    .replace(/\d+/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}
