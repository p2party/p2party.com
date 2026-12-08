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

describe("the words section, folded", () => {
  test("it starts closed, one line that says whether the words work", () => {
    const { html } = shown(room(false, true));
    expect(html).toStartWith('<details class="room-words"><summary>');
    expect(html).not.toContain("<details open");
    const summary = /<summary>(.*?)<\/summary>/u.exec(html)![1];
    expect(summary.replace(/<[^>]+>/gu, "")).toBe("Words and PIN On");
  });

  test("the line names each state", () => {
    const line = (words: Partial<PeerRoomSession["words"]>) => {
      const session = room(true, words.on ?? false);
      Object.assign(session.words, words);
      return /<summary>(.*?)<\/summary>/u
        .exec(shown(session).html)![1]
        .replace(/<[^>]+>/gu, "");
    };
    expect(line({ on: false })).toBe("Words and PIN Off");
    expect(line({ on: true, pending: true })).toBe(
      "Words and PIN Waiting for members",
    );
    expect(line({ on: true, stale: true })).toBe(
      "Words and PIN Stopped working",
    );
  });
});

describe("the words switch, for every member", () => {
  test("the person managing invitations can turn it on, and is told who is seen", () => {
    const { disabled, text } = shown(room(true, false));
    expect(disabled).toBe(false);
    expect(text).toContain(
      "With words enabled, the signaling service (signaling.p2party.com) can see your IP and the IP of anyone joining with them.",
    );
    expect(text).not.toContain("even when the link uses different");
  });

  test("with servers chosen in Settings, it says where the words are held", () => {
    expect(shown(room(true, false, true)).text).toContain(
      "Words use this service even when the link uses different introduction servers.",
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
