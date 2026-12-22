/** Looks for <meta name="anneal-verification" content="..."> in the page head. */
export function hasMetaToken(html: string, token: string): boolean {
  // Only the head counts, so a comment box on the page cannot verify the site.
  const head = html.split(/<body[\s>]/i)[0]!.replace(/<!--[\s\S]*?-->/g, "");
  for (const [tag] of head.matchAll(/<meta\s[^>]*>/gi)) {
    const attribute = (name: string) =>
      new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const name = attribute("name");
    const content = attribute("content");
    if ((name?.[1] ?? name?.[2] ?? name?.[3])?.toLowerCase() !== "anneal-verification") continue;
    if ((content?.[1] ?? content?.[2] ?? content?.[3])?.trim() === token) return true;
  }
  return false;
}
