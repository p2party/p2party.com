import type { ReactNode } from "react";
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

export function PolicyLinks({ offline = false }: { offline?: boolean }) {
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

export function RoomJoinAction({
  children,
  action,
  offline,
}: {
  children: ReactNode;
  action?: string;
  offline?: boolean;
}) {
  return (
    <div className='room-join-action'>
      {children}
      <RoomAgreement action={action} offline={offline} />
    </div>
  );
}
