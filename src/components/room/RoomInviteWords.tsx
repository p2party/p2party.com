import { useState } from "react";
import p2party from "../../protocol/sdk";
import { resolveRoomInvite } from "../../protocol/roomAccess";
import { immediateRoomPolicy } from "../../protocol/v4";

export function RoomInviteWords({ inviteUrl }: { inviteUrl: string }) {
  const [words, setWords] = useState(""),
    [status, setStatus] = useState("");
  let invite;
  try {
    const url = new URL(inviteUrl);
    invite = resolveRoomInvite("/r/", url.hash, url.search);
  } catch {
    return null;
  }
  if (invite.kind !== "valid") return null;
  const actual = p2party.encodeRoomPolicyV2(invite.policy);
  const standard = p2party.encodeRoomPolicyV2(immediateRoomPolicy("nopin"));
  if (
    actual.length !== standard.length ||
    !actual.every((byte, i) => byte === standard[i])
  )
    return null;
  const roomUrl = invite.roomUrl;
  const reveal = async () => {
    if (words) {
      setWords("");
      setStatus("");
      return;
    }
    const capability = p2party.decodeRoomCapability(roomUrl);
    try {
      setWords(await p2party.encodeRoomCapabilityWords(capability));
    } catch {
      setStatus("Could not display the words. Use the invitation link.");
    } finally {
      capability.fill(0);
    }
  };
  return (
    <div className='room-invite-words'>
      <button
        type='button'
        aria-expanded={Boolean(words)}
        onClick={() => void reveal()}
      >
        {words ? "Hide invite words" : "Show 24 invite words"}
      </button>
      {words && (
        <>
          <p>
            Read or paste these words in order into <b>Enter a room</b> on
            p2party.com. Share them privately.
          </p>
          <p className='invite-phrase'>{words}</p>
          <button
            type='button'
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(words);
                setStatus("Words copied.");
              } catch {
                setStatus("Select the words to copy them.");
              }
            }}
          >
            Copy words
          </button>
        </>
      )}
      <span role='status'>{status}</span>
    </div>
  );
}
