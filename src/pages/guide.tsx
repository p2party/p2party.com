import { longDate } from "../lib/longDate";
import { Fragment, useEffect, type ReactNode } from "react";
import { guideHeadingId } from "../lib/guideHeadingId";
import { ArticleContents } from "../components/ArticleContents";
import { WalletGuide } from "./wallet";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { documentHref } from "../lib/nativeShell";
import { withReleaseValues } from "../lib/releases";

import { ProtocolWalkthrough } from "../components/protocol-walkthrough/Walkthrough";
import { CapabilityList } from "../components/guide/CapabilityList";
import { RegistryCheck } from "../components/guide/RegistryCheck";
import { SdkSizes } from "../components/guide/SdkSizes";
import { ServiceStatus } from "../components/guide/ServiceStatus";
import { TwoBrowserExample } from "../components/guide/TwoBrowserExample";
import { VersionTable } from "../components/guide/VersionTable";
import developers from "../content/developers.md?raw";
import security from "../content/security.md?raw";
import selfHosting from "../content/self-hosting.md?raw";
import about from "../content/about.md?raw";
import changelog from "../content/changelog.md?raw";
import token from "../content/token.md?raw";
import guides from "../content/guides.json";
import protocol from "../content/protocol.md?raw";
import roadmap from "../content/roadmap.md?raw";

import whitepaper from "../content/whitepaper.md?raw";
import type { GuidePage } from "./registry";

type ArticlePage = Exclude<GuidePage, "wallet/help">;

const articles: Record<ArticlePage, string> = {
  protocol,
  roadmap,
  whitepaper,
  developers,
  security,
  "self-hosting": selfHosting,
  about,
  changelog,
  token,
};

/**
 * What a guide can place on a line of its own as {{part:name}}: content that
 * comes from data rather than from the guide's own text.
 */
const parts: Record<string, ReactNode> = {
  status: <CapabilityList />,
  "status-rooms": <CapabilityList topics={["rooms"]} />,
  "registry-check": <RegistryCheck />,
  example: <TwoBrowserExample />,
  versions: <VersionTable />,
  sizes: <SdkSizes />,
  "service-status": <ServiceStatus />,
};

/**
 * The guide's Markdown, with release values filled in, cut into text and the
 * parts between it. An unknown part fails the build like an unknown value.
 */
const pieces = (markdown: string) =>
  withReleaseValues(markdown)
    .split(/^\{\{part:([a-z-]+)\}\}$/mu)
    .map((piece, index) => {
      if (index % 2 === 0) return { markdown: piece };
      if (!(piece in parts))
        throw new Error(`Unknown guide part {{part:${piece}}}`);
      return { part: parts[piece] };
    });

const Guide = ({ page }: { page: GuidePage }) => {
  const { title, description } = guides[page];
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · p2party`;
    return () => {
      document.title = previous;
    };
  }, [title]);

  if (page === "wallet/help") return <WalletGuide />;
  const { updated } = guides[page];

  const headings = [...articles[page].matchAll(/^## (.+)$/gm)].map(
    (match) => match[1],
  );
  const sections = headings.map((title) => ({
    id: guideHeadingId(title),
    title,
  }));
  if (page === "protocol")
    sections.unshift({ id: "walkthrough", title: "Walk through the protocol" });
  return (
    <main className='site-reading'>
      <header
        className={
          page === "protocol"
            ? "site-reading-header protocol-header"
            : "site-reading-header"
        }
      >
        <div>
          <h1 className='site-title'>{title}</h1>
          <p className='site-intro'>{description}</p>
          <p className='site-meta'>
            Updated <time dateTime={updated}>{longDate(updated)}</time>
          </p>
        </div>
        {page === "protocol" && (
          <nav aria-label='Protocol questions'>
            <a href='#when-both-wallets-are-offline'>
              Can I accept a payment offline?
            </a>
            <a href='#what-hazel-still-needs'>
              What does Hazel need for mainnet?
            </a>
          </nav>
        )}
      </header>
      {page === "protocol" && <ProtocolWalkthrough />}
      <div className='site-reading-grid'>
        <ArticleContents sections={sections} />
        <div className='site-article-column'>
          <article className='site-paper blog-prose' data-guide={page}>
            {pieces(articles[page]).map((piece, index) =>
              "part" in piece ? (
                <Fragment key={index}>{piece.part}</Fragment>
              ) : (
                <ReactMarkdown
                  key={index}
                  remarkPlugins={[remarkGfm]}
                  urlTransform={(url) => documentHref(defaultUrlTransform(url))}
                  components={{
                    ...(page === "security" && {
                      table: ({ children }) => (
                        <table role='table'>{children}</table>
                      ),
                    }),
                    h2: ({ children }) => (
                      <h2 id={guideHeadingId(String(children))}>{children}</h2>
                    ),
                  }}
                >
                  {piece.markdown}
                </ReactMarkdown>
              ),
            )}
          </article>
        </div>
      </div>
    </main>
  );
};

export default Guide;
