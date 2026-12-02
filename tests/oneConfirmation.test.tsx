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
const { ServerNotice } = await import("../src/components/alerts/ServerNotice");
const { JoinRoomWords } = await import("../src/components/alerts/ConnectAlert");
const { useConnectDialog } = await import("../src/hooks/useConnectDialog");
const {
  acknowledgedServers,
  canonicalServer,
  isServerAcknowledged,
  SERVER_NOTICE_KEY,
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
  test("the notice says it in plain words and links the privacy policy", () => {
    const html = renderToString(<ServerNotice serverUrl={SERVER} />);
    const text = words(html);
    expect(text).toContain("signaling.p2party.com sees your IP address");
    expect(text).toContain(
      "which devices join this room. Peers you connect to can also see your IP.",
    );
    expect(text).toContain("agree to the Terms of Service and Privacy Policy.");
    expect(html).not.toContain("<details");
    expect(html).toMatch(
      /<a[^>]*href="\/privacy-policy\/?"[^>]*>Privacy Policy<\/a>/u,
    );
    expect(withoutHost(text)).not.toMatch(PROTOCOL_TERMS);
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
    expect(words(first)).toContain(
      "sees your IP address and which devices join this room",
    );
    const again = renderToString(
      <JoinRoomWords serverUrl={SERVER} acknowledged roomPolicy={policy} />,
    );
    expect(words(again)).not.toContain("IP address");
  });

  test("protocol terms are only behind Details", () => {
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
        const [outside, details = ""] = html.split("<details");
        expect(withoutHost(words(outside))).not.toMatch(PROTOCOL_TERMS);
        expect(details).toMatch(/<summary[^>]*>Details<\/summary>/u);
        expect(words(details)).toContain("hybrid ML-KEM-768 + interactive 3DH");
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
});
