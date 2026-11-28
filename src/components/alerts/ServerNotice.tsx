import { Link } from "../link";
import { serverHost } from "../../lib/serverNotice";

/**
 * What joining a room exposes, said once and in plain words: the browser
 * contacts a server, which sees its IP address, and so may the others in the
 * room. It sits in the dialog where the visitor decides to make or join a
 * room, and is not shown again for the same server on this device.
 */
export const ServerNotice = ({ serverUrl }: { serverUrl: string }) => (
  <div className='border-2 border-zinc-950 bg-zinc-50 p-3 text-sm leading-relaxed text-zinc-800 dark:border-zinc-200 dark:bg-zinc-900 dark:text-zinc-200'>
    <p>
      To find the others, your browser connects to the server at{" "}
      <span className='font-mono break-all'>{serverHost(serverUrl)}</span>. That
      server sees your IP address, and the others in the room may see it too.
      You can choose a different server in Settings.
    </p>
    <p className='mt-2'>
      By continuing, you agree to the{" "}
      <Link
        href={"/privacy-policy/"}
        target='_blank'
        rel='noopener noreferrer'
        className='underline'
      >
        Privacy Policy
      </Link>{" "}
      and the{" "}
      <Link
        href={"/terms-of-service/"}
        target='_blank'
        rel='noopener noreferrer'
        className='underline'
      >
        Terms of Service
      </Link>
      .
    </p>
  </div>
);
