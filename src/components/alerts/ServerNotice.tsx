import { Link } from "../link";
import { serverHost } from "../../lib/serverNotice";

/**
 * What joining a room exposes, said once and in plain words: the browser
 * contacts a server, which sees its IP address, and so may the others in the
 * room. It sits in the dialog where the visitor decides to make or join a
 * room, and is not shown again for the same server on this device.
 */
export const ServerNotice = ({
  serverUrl,
  compact = false,
}: {
  serverUrl: string;
  compact?: boolean;
}) => {
  const operator = (
    <p>
      <span className='font-mono break-all'>{serverHost(serverUrl)}</span>{" "}
      introduces the room members. It sees your IP address and who joins the
      same room. Direct peers can see your IP too. Change this server in
      Settings.
    </p>
  );
  return (
    <div className='border-l-2 border-zinc-400 pl-3 text-sm leading-relaxed text-zinc-700 dark:border-zinc-500 dark:text-zinc-300'>
      {compact ? (
        <details>
          <summary className='cursor-pointer'>
            Who can see my connection?
          </summary>
          {operator}
        </details>
      ) : (
        operator
      )}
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
};
