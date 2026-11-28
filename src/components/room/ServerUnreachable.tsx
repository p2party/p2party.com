import { useId } from "react";

import { Button } from "../button";
import { Link } from "../link";

export interface ServerUnreachableProps {
  /** The server's host, as Settings names it. */
  host: string;
  /** Whole seconds until the next attempt, or null when it is not known. */
  secondsToNextAttempt: number | null;
  onTryNow: () => void;
}

/**
 * What a joined room says while it cannot reach its server. Only the first
 * two sentences are a live region: they change when the state does, while
 * the countdown below them changes every second and would be read out every
 * second.
 */
const ServerUnreachable = ({
  host,
  secondsToNextAttempt,
  onTryNow,
}: ServerUnreachableProps) => {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className='shadow-brutal-sm mx-3 my-3 border-2 border-red-700 bg-red-50 p-4 text-red-950 lg:mx-0 dark:bg-red-950/40 dark:text-red-100'
    >
      <div role='status' aria-live='polite'>
        <h2 id={headingId} className='text-lg font-extrabold tracking-tight'>
          Can’t reach the server
        </h2>
        <p className='mt-1 text-sm leading-relaxed'>
          Your browser cannot reach{" "}
          <span className='font-mono break-all'>{host}</span>. Retrying
          automatically.
        </p>
      </div>
      {secondsToNextAttempt !== null && (
        <p className='mt-1 font-mono text-sm tabular-nums'>
          Next try in {secondsToNextAttempt} s.
        </p>
      )}
      <div className='mt-3 flex flex-wrap items-center gap-x-4 gap-y-2'>
        <Button
          color='red'
          onClick={onTryNow}
          className='shadow-brutal-sm cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
        >
          Try now
        </Button>
        <Link
          href='/changelog/'
          target='_blank'
          rel='noopener noreferrer'
          className='text-sm font-semibold underline underline-offset-2'
        >
          Check the service status
          <span className='sr-only'> (opens in a new tab)</span>
        </Link>
      </div>
    </section>
  );
};

export default ServerUnreachable;
