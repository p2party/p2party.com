import { describe, expect, test } from "bun:test";

// The SDK reads localStorage as it loads. Configurable, and only when nothing
// has stubbed it already: bun runs every test file in one process.
if (!("localStorage" in globalThis))
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      length: 0,
      clear: () => undefined,
      getItem: () => null,
      key: () => null,
      removeItem: () => undefined,
      setItem: () => undefined,
    } satisfies Storage,
    configurable: true,
    writable: true,
  });

const { renderToString } = await import("react-dom/server");
const { RoomAgreement, ServerNotice } =
  await import("../src/components/alerts/ServerNotice");
const { JoinRoomWords } = await import("../src/components/alerts/ConnectAlert");
const { useConnectDialog } = await import("../src/hooks/useConnectDialog");
const {
  acknowledgedServers,
  canonicalServer,
  isServerAcknowledged,
  SERVER_NOTICE_KEY,
  acceptServerTerms,
  hasServerConsent,
  invitationConsent,
  invitationDigest,
  startInvitationGeneration,
  rememberJoinedInvitation,
  withServerAcknowledged,
} = await import("../src/lib/serverNotice");
const { settlePurge } = await import("../src/hooks/usePurge");
const { immediateRoomPolicy } = await import("../src/protocol/v4");

const SERVER = "wss://signaling.p2party.com/ws";
const OTHER = "wss://signaling.example.org/ws";

const words = (html: string): string =>
  html
    .replace(/<!-- -->/gu, "")
    .replace(/<[^>]*>/gu, " ")
    .replace(/&#x27;|&#39;/gu, "'")
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ")
    .replace(/ ([.,])/gu, "$1")
    .trim();

/**
 * Words a newcomer should not meet outside a Details disclosure. The server's
 * own host name is shown as it is, so it is taken out before looking.
 */
const PROTOCOL_TERMS =
  /ML-KEM|3DH|CPace|WebRTC|STUN|TURN|signaling|capability|hybrid|cover/iu;
const withoutHost = (text: string) =>
  text.replaceAll("signaling.p2party.com", "");

describe("the server notice is remembered per server address", () => {
  test("a server is asked about once, and another server asks again", () => {
    let acknowledged = acknowledgedServers(undefined);
    expect(isServerAcknowledged(acknowledged, SERVER)).toBe(false);
    acknowledged = withServerAcknowledged(acknowledged, SERVER);
    expect(isServerAcknowledged(acknowledged, SERVER)).toBe(true);
    expect(isServerAcknowledged(acknowledged, OTHER)).toBe(false);
    expect(withServerAcknowledged(acknowledged, SERVER)).toEqual([
      canonicalServer(SERVER),
    ]);
  });

  test("one address in two spellings is one server", () => {
    const acknowledged = withServerAcknowledged(
      [],
      ` WSS://Signaling.P2party.com/ws `,
    );
    expect(isServerAcknowledged(acknowledged, SERVER)).toBe(true);
  });

  test("whatever else storage holds is ignored", () => {
    expect(acknowledgedServers("not a list")).toEqual([]);
    expect(acknowledgedServers([SERVER, 7, null])).toEqual([SERVER]);
  });
});

describe("what the visitor is told, where they decide", () => {
  test("the notice says it in two plain lines; the agreement links the policies", () => {
    const html = renderToString(<ServerNotice serverUrl={SERVER} />);
    const text = words(html);
    expect(text).toBe(
      "p2party’s server sees your IP and who joins; members see each other’s IP. If a direct link fails, it relays encrypted messages and sees their size and timing.",
    );
    expect(html.match(/<p>/gu)?.length).toBe(2);
    expect(html).not.toContain("<details");
    expect(withoutHost(text)).not.toMatch(PROTOCOL_TERMS);
    // Another server is named by its host, so the visitor knows whose it is.
    expect(words(renderToString(<ServerNotice serverUrl={OTHER} />))).toContain(
      "signaling.example.org sees your IP and who joins",
    );
    const agreement = renderToString(<RoomAgreement action='Create room' />);
    expect(words(agreement)).toBe(
      "By clicking Create room, you agree to the Terms of Service and Privacy Policy.",
    );
    expect(agreement).toMatch(
      /<a[^>]*href="\/privacy-policy\/?"[^>]*>Privacy Policy<\/a>/u,
    );
  });

  test("the join dialog says it until this browser has seen it for the server", () => {
    const policy = immediateRoomPolicy("nopin");
    const first = renderToString(
      <JoinRoomWords
        serverUrl={SERVER}
        acknowledged={false}
        roomPolicy={policy}
      />,
    );
    expect(words(first)).toContain("sees your IP and who joins");
    const again = renderToString(
      <JoinRoomWords serverUrl={SERVER} acknowledged roomPolicy={policy} />,
    );
    expect(words(again)).not.toContain("IP");
    for (const html of [first, again]) {
      expect(words(html)).toContain(
        "By clicking Join room, you agree to the Terms of Service and Privacy Policy.",
      );
      expect(html.match(/href="\/terms-of-service\/"/gu)?.length).toBe(1);
      expect(html.match(/href="\/privacy-policy\/"/gu)?.length).toBe(1);
    }
  });

  test("scheduled rooms explain the wait before the first and returning joins", () => {
    const policy = immediateRoomPolicy("pin");
    for (const acknowledged of [false, true]) {
      const render = (coverMode: "immediate" | "scheduled") =>
        words(
          renderToString(
            <JoinRoomWords
              serverUrl={SERVER}
              acknowledged={acknowledged}
              roomPolicy={{ ...policy, coverMode }}
            />,
          ).split("<details")[0],
        );
      expect(render("scheduled")).toContain(
        "This room sends on a fixed schedule, so messages wait until members connect directly.",
      );
      expect(render("scheduled")).not.toContain("relays");
      expect(render("immediate")).not.toContain("fixed schedule");
    }
  });

  test("the join dialog has no protocol terms and nothing folded away", () => {
    for (const policy of [
      immediateRoomPolicy("nopin"),
      immediateRoomPolicy("pin"),
    ])
      for (const acknowledged of [false, true]) {
        const html = renderToString(
          <JoinRoomWords
            serverUrl={SERVER}
            acknowledged={acknowledged}
            roomPolicy={policy}
          />,
        );
        expect(html).not.toContain("<details");
        expect(withoutHost(words(html))).not.toMatch(PROTOCOL_TERMS);
      }
  });
});

describe("a room's own dialog flags", () => {
  test("a new room's dialog is neither open nor dismissed until the layout decides", () => {
    const Probe = () => {
      const { isOpen, wasDismissed } = useConnectDialog(undefined);
      return <i>{`${String(isOpen)} ${String(wasDismissed)}`}</i>;
    };
    expect(words(renderToString(<Probe />))).toBe("false false");
  });
});

describe("purging", () => {
  const storage = (rows: Record<string, string>) => {
    const map = new Map(Object.entries(rows));
    return {
      map,
      storage: {
        get length() {
          return map.size;
        },
        clear: () => map.clear(),
        getItem: (key: string) => map.get(key) ?? null,
        key: (index: number) => [...map.keys()][index] ?? null,
        removeItem: (key: string) => {
          map.delete(key);
        },
        setItem: (key: string, value: string) => {
          map.set(key, value);
        },
      } satisfies Storage,
    };
  };
  const steps = {
    purge: async () => undefined,
    purgeIdentity: async () => undefined,
    purgeRoom: async () => undefined,
  };

  test("purging everything forgets which servers were acknowledged", async () => {
    const { map, storage: store } = storage({
      [SERVER_NOTICE_KEY]: JSON.stringify([SERVER]),
    });
    await settlePurge(
      "everything",
      undefined,
      steps,
      () => store,
      async () => undefined,
    );
    expect(map.has(SERVER_NOTICE_KEY)).toBe(false);
  });

  test("purging one room keeps them", async () => {
    const { map, storage: store } = storage({
      [SERVER_NOTICE_KEY]: JSON.stringify([SERVER]),
    });
    await settlePurge(
      "room",
      "ab".repeat(32),
      steps,
      () => store,
      async () => undefined,
    );
    expect(map.get(SERVER_NOTICE_KEY)).toBe(JSON.stringify([SERVER]));
  });

  test("accepted servers, certified invitations and in-flight admissions have separate lifetimes", async () => {
    const { map, storage: store } = storage({
      [SERVER_NOTICE_KEY]: JSON.stringify([SERVER]),
    });
    const originalWindow = Object.getOwnPropertyDescriptor(
      globalThis,
      "window",
    );
    const tab = Object.assign(new EventTarget(), { localStorage: store });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: tab,
    });
    try {
      const anchor = "a".repeat(128);
      const first = await invitationDigest("first synthetic invitation");
      const replacement = await invitationDigest(
        "replacement synthetic invitation",
      );
      expect(first).toHaveLength(128);
      expect(invitationConsent(first, anchor)).toBe("no history");
      const pending = await startInvitationGeneration();
      rememberJoinedInvitation(first, anchor, pending);
      expect(invitationConsent(first, anchor)).toBe("accepted");
      expect(invitationConsent(first, "b".repeat(128))).toBe("new room");
      expect(invitationConsent(replacement, anchor)).toBe("other invitation");
      // Another tab resets the identity and keeps the separate server preferences.
      await settlePurge(
        "identity",
        undefined,
        steps,
        () => store,
        async () => undefined,
      );
      expect(map.get(SERVER_NOTICE_KEY)).toBe(JSON.stringify([SERVER]));
      rememberJoinedInvitation(first, anchor, pending);
      expect(invitationConsent(first, anchor)).toBe("no history");
      const next = await startInvitationGeneration();
      expect(next).not.toBe(pending);
      rememberJoinedInvitation(first, anchor, pending);
      expect(invitationConsent(first, anchor)).toBe("no history");
      rememberJoinedInvitation(replacement, anchor, next);
      expect(invitationConsent(replacement, anchor)).toBe("accepted");
      await settlePurge(
        "everything",
        undefined,
        steps,
        () => store,
        async () => undefined,
      );
      expect(map.size).toBe(0);
      expect(invitationConsent(replacement, anchor)).toBe("no history");
      expect(
        [...map.values()].some((value) =>
          value.includes("synthetic invitation"),
        ),
      ).toBe(false);
    } finally {
      if (originalWindow)
        Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  test("a tab with blocked storage can join and revoke its in-memory permission", async () => {
    const originalWindow = Object.getOwnPropertyDescriptor(
      globalThis,
      "window",
    );
    const blocked = () => {
      throw new DOMException("Storage is blocked", "SecurityError");
    };
    const tab = Object.defineProperty(new EventTarget(), "localStorage", {
      get: blocked,
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: tab,
    });
    try {
      const digest = await invitationDigest(
        "synthetic invitation with no selected servers",
      );
      const anchor = "c".repeat(128);
      const generation = await startInvitationGeneration();
      rememberJoinedInvitation(digest, anchor, generation);
      expect(invitationConsent(digest, anchor)).toBe("accepted");
      acceptServerTerms(SERVER);
      expect(hasServerConsent(SERVER)).toBe(true);
      const result = await settlePurge(
        "identity",
        undefined,
        steps,
        blocked,
        async () => undefined,
      );
      expect(result.tone).toBe("bad");
      expect(hasServerConsent(SERVER)).toBe(true);
      rememberJoinedInvitation(digest, anchor, generation);
      expect(invitationConsent(digest, anchor)).toBe("no history");
      await settlePurge(
        "everything",
        undefined,
        steps,
        blocked,
        async () => undefined,
      );
      expect(hasServerConsent(SERVER)).toBe(false);
    } finally {
      if (originalWindow)
        Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});
