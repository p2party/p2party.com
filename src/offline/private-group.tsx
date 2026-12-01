import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  PrivateGroupGuestDialog,
  PrivateGroupHostDialog,
} from "../components/PrivateGroupDialog";
import { isPrivateGroupInviteFragment } from "../lib/privateGroupInviteRoute";

const fragment = isPrivateGroupInviteFragment(location.hash)
  ? location.hash
  : undefined;
if (fragment) history.replaceState(null, "", location.href.split("#")[0]);

export default function SavedGroup() {
  const [dialog, setDialog] = useState<"host" | "guest" | null>(
    fragment ? "guest" : null,
  );
  const [invitation, setInvitation] = useState(fragment);
  const dismiss = () => {
    setDialog(null);
    setInvitation(undefined);
  };
  return (
    <div className='site-frame'>
      <header className='site-header'>
        <div className='site-bar'>
          <span className='site-brand'>p2party</span>
        </div>
      </header>
      <main className='mx-auto w-full max-w-2xl px-6 py-12'>
        <h1 className='text-4xl font-black tracking-tight'>Private group</h1>
        <p className='my-5'>
          Start a group or paste the invitation someone sent you. Everyone can
          use a copy of this file without visiting p2party.com.
        </p>
        <div className='flex flex-wrap items-center gap-5'>
          <button
            type='button'
            className='ex-button'
            onClick={() => setDialog("host")}
          >
            Host a private group
          </button>
          <button
            type='button'
            className='vol-secondary'
            onClick={() => setDialog("guest")}
          >
            Read a private invitation
          </button>
        </div>
        <p className='vol-note mt-5'>
          Your p2party.com connection settings belong to that website. Choose
          who can learn your network address when you start or join here. Share
          invitations and replies privately.
        </p>
      </main>
      {dialog === "host" && (
        <PrivateGroupHostDialog offline onDismiss={dismiss} />
      )}
      {dialog === "guest" && (
        <PrivateGroupGuestDialog
          offline
          fragment={invitation}
          onDismiss={dismiss}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("group")!).render(<SavedGroup />);
