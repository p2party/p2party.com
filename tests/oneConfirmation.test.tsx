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
const { RoomAgreement } = await import("../src/components/alerts/ServerNotice");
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
  test("the agreement links the policies", () => {
    const agreement = renderToString(<RoomAgreement action='Create room' />);
    expect(words(agreement)).toBe(
      "By clicking Create room, you agree to the Terms of Service and Privacy Policy.",
    );
    expect(agreement).toMatch(
      /<a[^>]*href="\/privacy-policy\/?"[^>]*>Privacy Policy<\/a>/u,
    );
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
  };

  test("purging everything forgets which servers were acknowledged", async () => {
    const { map, storage: store } = storage({
      [SERVER_NOTICE_KEY]: JSON.stringify([SERVER]),
    });
    await settlePurge(
      "everything",
      steps,
      () => store,
      async () => undefined,
    );
    expect(map.has(SERVER_NOTICE_KEY)).toBe(false);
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
        steps,
        blocked,
        async () => undefined,
      );
      expect(result.tone).toBe("bad");
      expect(hasServerConsent(SERVER)).toBe(true);
      rememberJoinedInvitation(digest, anchor, generation);
      expect(invitationConsent(digest, anchor)).toBe("no history");
      await settlePurge("everything", steps, blocked, async () => undefined);
      expect(hasServerConsent(SERVER)).toBe(false);
    } finally {
      if (originalWindow)
        Object.defineProperty(globalThis, "window", originalWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});
