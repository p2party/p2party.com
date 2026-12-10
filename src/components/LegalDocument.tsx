import { longDate } from "../lib/longDate";
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

import { ArticleContents } from "./ArticleContents";

export function Para({ children }: { children: ReactNode }) {
  return (
    <p className='mb-4 text-base/7 text-zinc-600 dark:text-zinc-300'>
      {children}
    </p>
  );
}

export function Ul({ children }: { children: ReactNode }) {
  return (
    <ul className='mb-4 list-disc space-y-1.5 pl-6 text-base/7 text-zinc-600 dark:text-zinc-300'>
      {children}
    </ul>
  );
}

// The numbered headings in each policy also supply its navigation, keeping
// the link labels and section IDs in step with the published text.
const sectionId = (heading: string) => "section-" + heading.split(".")[0];

export function SectionHeading({ children }: { children: string }) {
  return <h2 id={sectionId(children)}>{children}</h2>;
}

export function LegalDocument({
  title,
  updated,
  children,
}: {
  title: string;
  /** When this document's text last changed, as YYYY-MM-DD. */
  updated: string;
  children: ReactElement<{ children: ReactNode }>;
}) {
  const sections = Children.toArray(children.props.children).flatMap(
    (child) => {
      if (
        !isValidElement<{ children: string }>(child) ||
        child.type !== SectionHeading
      )
        return [];
      const title = child.props.children;
      return [{ id: sectionId(title), title }];
    },
  );

  return (
    <main className='site-reading'>
      <header className='site-reading-header'>
        <h1 className='site-title'>{title}</h1>
        <p className='site-meta'>
          Effective <time dateTime='2024-10-17'>17 October 2024</time> · Updated{" "}
          <time dateTime={updated}>{longDate(updated)}</time>
        </p>
      </header>
      <div className='site-reading-grid'>
        <ArticleContents sections={sections} />
        {children}
      </div>
    </main>
  );
}
