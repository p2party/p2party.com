import PrivateGroupMessages from "./PrivateGroupMessages";
import { seatLabel, type GroupContact } from "../lib/privateGroupInvite";
import type {
  PrivateGroupSeat,
  PrivateGroupMessage,
  PrivateGroupTopology,
} from "../lib/privateGroupTransport";

export type GroupMessage = PrivateGroupMessage & { id: number };

export default function PrivateGroupConversation({
  seat,
  topology,
  contacts,
  messages,
  send,
}: {
  seat: PrivateGroupSeat;
  topology: PrivateGroupTopology;
  contacts: Partial<Record<PrivateGroupSeat, GroupContact>>;
  messages: GroupMessage[];
  send: (text: string) => Promise<void>;
}) {
  const named = (who: PrivateGroupSeat) => {
    const role = seatLabel(who),
      alias = contacts[who]?.name || role;
    return alias === role ? role : alias + " (" + role + ")";
  };
  return (
    <>
      <h3>
        {topology === "guest-pair"
          ? "The two guests are still connected"
          : "All three people are connected"}
      </h3>
      <p className='vol-note'>
        {topology === "guest-pair" ? (
          <>
            {named("host")} left. Messages now go only to {named("guest1")} and{" "}
            {named("guest2")}.
          </>
        ) : (
          <>
            {named("host")}, {named("guest1")} and {named("guest2")}. You’re{" "}
            {named(seat)}.
          </>
        )}
      </p>
      {topology !== "guest-pair" && (
        <p className='vol-note' role='status'>
          {topology === "direct"
            ? "Guests are connected directly."
            : "Guest messages pass through the host."}
        </p>
      )}
      <PrivateGroupMessages
        messages={messages.map((message) => ({
          ...message,
          sender: named(message.from),
          mine: message.from === seat,
        }))}
        send={send}
      />
    </>
  );
}
