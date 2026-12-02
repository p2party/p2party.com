import { longDate } from "../lib/longDate";
import { Fragment, use, useEffect, type ReactNode } from "react";
import { ArticleContents } from "../components/ArticleContents";
import { WalletGuide } from "./wallet";

import { ProtocolWalkthrough } from "../components/protocol-walkthrough/Walkthrough";
import { CapabilityList } from "../components/guide/CapabilityList";
import { RegistryCheck } from "../components/guide/RegistryCheck";
import { SdkSizes } from "../components/guide/SdkSizes";
import { ServiceStatus } from "../components/guide/ServiceStatus";
import { TwoBrowserExample } from "../components/guide/TwoBrowserExample";
import { VersionTable } from "../components/guide/VersionTable";
import guides from "../content/guides.json";
import { loadArticle, type GuideArticle } from "../lib/guideArticles";
import type { GuidePage } from "./registry";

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

const GuideBody = ({ article }: { article: GuideArticle }) =>
  article.pieces.map((piece, index) => {
    if ("html" in piece)
      return (
        <div
          key={index}
          className='guide-prose-block'
          dangerouslySetInnerHTML={{ __html: piece.html }}
        />
      );
    if (!Object.hasOwn(parts, piece.part))
      throw new Error(`Unknown guide part {{part:${piece.part}}}`);
    return <Fragment key={index}>{parts[piece.part]}</Fragment>;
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

  const article = use(loadArticle(page));
  const body = <GuideBody article={article} />;
  if (page === "wallet/help") return <WalletGuide>{body}</WalletGuide>;
  const { updated } = guides[page];
  const sections =
    page === "protocol"
      ? [
          { id: "walkthrough", title: "Walk through the protocol" },
          ...article.sections,
        ]
      : article.sections;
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
            {body}
          </article>
        </div>
      </div>
    </main>
  );
};

export default Guide;
