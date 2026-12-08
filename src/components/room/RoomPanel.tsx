import { useId } from "react";

import { Button } from "../button";

import type { ComponentProps, ReactNode } from "react";

/**
 * What stands before a conversation when the room needs the visitor first:
 * joining it, joining it again, or learning why it did not open. One heading,
 * what to know, and the next thing to do.
 */
export function RoomPanel({
  title,
  children,
  page = false,
}: {
  title: string;
  children: ReactNode;
  page?: boolean;
}) {
  const headingId = useId();
  const Heading = page ? "h1" : "h2";
  return (
    <section
      aria-labelledby={headingId}
      className={
        page
          ? "room-panel site-tokens mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-10"
          : "room-panel site-tokens shadow-brutal-sm mx-3 my-3 border-2 border-zinc-950 bg-white p-5 sm:p-6 lg:mx-0 dark:border-zinc-200 dark:bg-zinc-950"
      }
    >
      <Heading
        id={headingId}
        className='text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white'
      >
        {title}
      </Heading>
      {children}
    </section>
  );
}

/** A panel's sentence. */
export const RoomPanelText = (props: ComponentProps<"p">) => (
  <p
    {...props}
    className='mt-2 max-w-prose text-base leading-relaxed text-zinc-600 dark:text-zinc-300'
  />
);

/** A panel's main button. */
export const RoomPanelAction = (props: {
  onClick: () => void;
  disabled?: boolean;
  "aria-describedby"?: string;
  children: ReactNode;
}) => (
  <Button
    {...props}
    color='orange'
    className='shadow-brutal-sm mt-4 cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
  />
);
