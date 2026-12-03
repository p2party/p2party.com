/** Keep the current website page open when a reader follows an outside source. */
export function externalLinkAttributes(href: string, rel = "") {
  if (!/^(?:https?:)?\/\//iu.test(href)) return {};
  const url = URL.parse(href, "https://p2party.com");
  if (!url) return {};
  const host = url.hostname.replace(/\.$/u, "");
  if (host === "p2party.com" || host.endsWith(".p2party.com")) return {};
  const tokens = new Set(rel.split(/\s+/u).filter(Boolean));
  tokens.add("noopener");
  tokens.add("noreferrer");
  return { target: "_blank", rel: [...tokens].join(" ") };
}
