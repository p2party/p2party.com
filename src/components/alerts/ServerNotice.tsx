import { Link } from "../link";
import { serverHost } from "../../lib/serverNotice";

export const ServerNotice = ({
  serverUrl,
  acknowledged = false,
  allowRelay = true,
}: {
  serverUrl: string;
  acknowledged?: boolean;
  allowRelay?: boolean;
}) => (
  <div className='space-y-1 border-l-2 border-zinc-400 pl-3 text-sm leading-snug text-zinc-700 dark:border-zinc-500 dark:text-zinc-300'>
    <p>
      <strong className='break-all'>{serverHost(serverUrl)}</strong> sees your
      IP address and which devices join this room. Peers you connect to can also
      see your IP.
      {allowRelay &&
        " If a direct connection fails, this operator can briefly carry encrypted messages and small files. It sees their timing and size."}
    </p>
    <p>
      {acknowledged
        ? "You have agreed to the"
        : "To use this server, agree to the"}{" "}
      <Link
        href='/terms-of-service/'
        target='_blank'
        rel='noopener noreferrer'
        className='underline'
      >
        Terms of Service
      </Link>{" "}
      and{" "}
      <Link
        href='/privacy-policy/'
        target='_blank'
        rel='noopener noreferrer'
        className='underline'
      >
        Privacy Policy
      </Link>
      .
    </p>
  </div>
);
