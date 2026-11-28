import { useId } from "react";

import { Button } from "../button";

/**
 * A room the visitor opened but is not in: they pressed Cancel in the join
 * dialog, or Leave room. It says so and offers the one thing to do next.
 * Cancelling used to leave a red badge reading "press to connect to the
 * signaling server and discover new peers".
 */
const NotJoined = ({ onJoin }: { onJoin: () => void }) => {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className='shadow-brutal-sm mx-3 my-3 border-2 border-zinc-950 bg-white p-5 sm:p-6 lg:mx-0 dark:border-zinc-200 dark:bg-zinc-950'
    >
      <h2
        id={headingId}
        className='text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white'
      >
        You are not in this room
      </h2>
      <p className='mt-2 max-w-prose text-base leading-relaxed text-zinc-600 dark:text-zinc-300'>
        No one in the room can see you or send you anything until you join.
      </p>
      <Button
        color='orange'
        onClick={onJoin}
        className='shadow-brutal-sm mt-4 cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
      >
        Join this room
      </Button>
    </section>
  );
};

export default NotJoined;
