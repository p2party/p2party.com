import { useId, useState } from "react";

import { Button } from "../button";
import { Link } from "../link";
import {
  inviteProblemWords,
  type InviteProblem,
} from "../../lib/inviteProblems";
import RoomSetupAlert from "../RoomSetupAlert";

/**
 * A room address that cannot be opened: what is wrong in a fixed sentence,
 * what to do about it, and two ways on, a new room or the home page. It used
 * to be a red box reading "Room invitation fragment is missing" and nothing
 * to click.
 */
const InvitationProblem = ({ problem }: { problem: InviteProblem }) => {
  const headingId = useId();
  const [roomSetupOpen, setRoomSetupOpen] = useState(false);
  const words = inviteProblemWords(problem);

  return (
    <div className='flex min-h-0 flex-1 items-start justify-center overflow-y-auto p-3 sm:items-center sm:p-6'>
      <section
        aria-labelledby={headingId}
        className='shadow-brutal-sm w-full max-w-xl border-2 border-zinc-950 bg-white p-5 sm:p-8 dark:border-zinc-200 dark:bg-zinc-950'
      >
        <div role='status' aria-live='polite'>
          <h1
            id={headingId}
            className='text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white'
          >
            {words.headline}
          </h1>
          <p className='mt-2 text-base leading-relaxed text-zinc-600 dark:text-zinc-300'>
            {words.nextStep}
          </p>
        </div>
        <div className='mt-6 flex flex-wrap items-center gap-x-5 gap-y-3'>
          <Button
            color='orange'
            onClick={() => setRoomSetupOpen(true)}
            className='shadow-brutal-sm cursor-pointer rounded-none border-2 border-zinc-950 px-6 py-2.5 font-semibold dark:border-zinc-200'
          >
            Start a new room
          </Button>
          <Link
            href='/'
            className='font-semibold text-orange-700 underline underline-offset-2 dark:text-orange-400'
          >
            Go to the home page
          </Link>
        </div>
        <details className='mt-6 text-sm text-zinc-500 dark:text-zinc-400'>
          <summary className='cursor-pointer'>Details</summary>
          <p className='mt-1'>{words.detail}</p>
          {problem.kind === "retired-crypto" && (
            <a
              className='underline'
              href='/protocol/#retiring-cryptographic-algorithms'
            >
              See the current algorithm policy
            </a>
          )}
        </details>
      </section>
      <RoomSetupAlert isOpen={roomSetupOpen} setIsOpen={setRoomSetupOpen} />
    </div>
  );
};

export default InvitationProblem;
