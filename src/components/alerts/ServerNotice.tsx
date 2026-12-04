import { serverHost } from "../../lib/roomConnection";

export const ServerNotice = ({
  serverUrl,
  acknowledged = false,
  allowRelay = true,
  joining = false,
}: {
  serverUrl: string;
  acknowledged?: boolean;
  allowRelay?: boolean;
  joining?: boolean;
}) => (
  <div className='space-y-1 border-l-2 border-zinc-400 pl-3 text-sm leading-snug text-zinc-700 dark:border-zinc-500 dark:text-zinc-300'>
    <p>
      <strong className='break-all'>{serverHost(serverUrl)}</strong> sees your
      IP address and which devices join this room. Peers you connect to can also
      see your IP.
      {allowRelay &&
        " If a direct connection fails, this operator can briefly carry encrypted messages and small files. It sees their timing and size."}
    </p>
    {!joining && (
      <p>
        {acknowledged
          ? "You have agreed to the"
          : "To use this server, agree to the"}{" "}
        <PolicyLinks />.
      </p>
    )}
  </div>
);

function PolicyLink({
  href,
  offline,
  children,
}: {
  href: string;
  offline: boolean;
  children: string;
}) {
  return (
    <a
      href={offline ? "https://p2party.com" + href : href}
      target='_blank'
      rel='noopener noreferrer'
      className='underline'
    >
      {children}
    </a>
  );
}

function PolicyLinks({ offline = false }: { offline?: boolean }) {
  return (
    <>
      <PolicyLink href='/terms-of-service/' offline={offline}>
        Terms of Service
      </PolicyLink>
      {" and "}
      <PolicyLink href='/privacy-policy/' offline={offline}>
        Privacy Policy
      </PolicyLink>
    </>
  );
}

export function RoomAgreement({
  action = "Join room",
  offline = false,
}: {
  action?: string;
  offline?: boolean;
}) {
  return (
    <p className='room-join-terms text-sm leading-snug'>
      By clicking {action}, you agree to the <PolicyLinks offline={offline} />.
    </p>
  );
}
