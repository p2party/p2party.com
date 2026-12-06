import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { RoomWords } from "../src/components/room/RoomWords";
import type { PeerRoomSession } from "../src/hooks/usePeerRoomSession";

/** The parts of a session the switch reads. */
const room = (
  isHost: boolean,
  on: boolean,
  chosenServers = false,
): PeerRoomSession =>
  ({
    isHost,
    chosenServers,
    words: {
      on,
      name: on ? "brave otter" : undefined,
      pin: on ? "amber delta coral oak" : undefined,
      pending: false,
      stale: false,
      busy: false,
      set: async () => {},
    },
  }) as unknown as PeerRoomSession;

const shown = (session: PeerRoomSession) => {
  const html = renderToStaticMarkup(<RoomWords room={session} />);
  return {
    html,
    disabled: /<input[^>]*disabled/u.test(html),
    text: html.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " "),
  };
};

describe("the words switch, for every member", () => {
  test("the person managing invitations can turn it on, and is told who is seen", () => {
    const { disabled, text } = shown(room(true, false));
    expect(disabled).toBe(false);
    expect(text).toContain(
      "Let people join with words and a PIN Our server will see you and anyone who joins that way.",
    );
    expect(text).not.toContain("held at our signaling server");
  });

  test("with servers chosen in Settings, it says where the words are held", () => {
    expect(shown(room(true, false, true)).text).toContain(
      "The words are held at our signaling server.",
    );
  });

  test("anyone else can turn it off while it is on", () => {
    const { disabled, text } = shown(room(false, true));
    expect(disabled).toBe(false);
    expect(text).toContain("Anyone here can turn it off.");
    expect(text).toContain("brave otter");
  });

  test("anyone else sees why they cannot turn it on", () => {
    const { disabled, text } = shown(room(false, false));
    expect(disabled).toBe(true);
    expect(text).toContain(
      "Only the person managing invitations can turn it on.",
    );
  });
});
