import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PrivateGroupSharing,
  RoomFactsLine,
} from "../src/components/PrivateGroupSharing";
import { introductionLookup, type PrivateOptions } from "@p2party/rooms";
import { roomConfiguration } from "../src/lib/roomConnection";

function sharing(config: PrivateOptions, options = {}) {
  return renderToStaticMarkup(
    <PrivateGroupSharing
      config={config}
      restrictDirect={false}
      offline={false}
      paid={false}
      id='recipients'
      {...options}
    />,
  );
}

/** The visible lines under "Who sees what". */
const lines = (html: string) =>
  [...html.matchAll(/<li>([\s\S]*?)<\/li>/gu)].map(([, inner]) =>
    inner
      .replace(/<[^>]*>/gu, "")
      .replace(/&#x27;|&#39;/gu, "'")
      .replace(/\s+/gu, " ")
      .trim(),
  );
const wordCount = (text: string) =>
  text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

test("a hosted invite says, in three lines at most, who can match the guest to the room", () => {
  const view = sharing(roomConfiguration("blind"), {
    afterIntroduction: introductionLookup(),
  });
  const said = lines(view);
  expect(said.length).toBeLessThanOrEqual(3);
  expect(wordCount(said.join(" "))).toBeLessThanOrEqual(60);
  expect(said[0]).toBe("Members see your IP and messages.");
  expect(said[2]).toBe(
    "The address lookup at stun.p2party.com can see your IP if used.",
  );
  expect(said[1]).toContain(
    "validator-1.p2party.com and validator-2.p2party.com can see your IP when contacted.",
  );
  expect(said[1]).toContain(
    "Joining through signaling.p2party.com can link your IP to the room.",
  );
  expect(said[1]).toContain("encrypted offline texts for up to 24 hours");
  expect(said[1]).toContain("Pickup links your IP to the deleted copy.");
  for (const line of said)
    expect(line).not.toMatch(
      /STUN(?!\.)|operator|coordinator|peer-hosted|testnet/iu,
    );
  expect(
    lines(sharing(roomConfiguration("blind"), { paid: true })).join(" "),
  ).toContain("testnet payment is public");
});

test("inviter-only and lookup-off name who still sees the address", () => {
  const view = lines(
    sharing(roomConfiguration("blind", { lookup: false }), {
      restrictDirect: true,
    }),
  );
  expect(view[0]).toBe("Your inviter sees your IP; members see your messages.");
  expect(view).toContain(
    "Address lookup is off; some networks may not connect.",
  );
  expect(view.join(" ")).not.toContain("VPN");
});

test("hand-carried offers and recovery name only the enabled services", () => {
  const offline = roomConfiguration("exchange", { lookup: false });
  const view = lines(sharing(offline, { offline: true, restrictDirect: true }));
  expect(view).toContain(
    "Anyone who reads the invitation or reply sees your IP.",
  );
  expect(view).toContain(
    "Address lookup is off; some networks may not connect.",
  );
  expect(view.join(" ")).not.toContain("whose room");
  const recover = lines(sharing({ ...offline, recovery: "blind" }));
  expect(recover).toContain(
    "Introduction servers validator-1.p2party.com and validator-2.p2party.com can see your IP when contacted.",
  );
  expect(recover.join(" ")).not.toContain("reads the invitation");
  expect(recover.join(" ")).not.toContain("deleted copy");
});

test("chosen stores and operators are named by the invitation, not by us", () => {
  const custom = roomConfiguration("blind", {
    recovery: "peers",
    service: {
      kind: "custom",
      origins: ["https://alpha.example:9443", "https://beta.example"],
      windowMs: 500,
    },
  });
  const view = lines(sharing(custom)).join(" ");
  expect(view).toContain(
    "alpha.example:9443 and beta.example can see your IP when contacted",
  );
  expect(view).not.toContain("signaling.p2party.com");
  expect(view).not.toContain("deleted copy");
  const pair = roomConfiguration("blind", {
    service: {
      kind: "operators",
      operators: [
        {
          name: "Alpha",
          origin: "https://alpha.example",
          store: "https://alpha.example",
          key: "a",
        },
        {
          name: "Beta",
          origin: "https://beta.example",
          store: "https://beta.example",
          key: "b",
        },
      ],
    } as PrivateOptions["service"],
  });
  // Chosen operators show their names and origins before anyone contacts them.
  expect(lines(sharing(pair)).join(" ")).toContain(
    "Alpha (https://alpha.example) and Beta (https://beta.example) can see your IP when contacted",
  );
  expect(renderToStaticMarkup(<RoomFactsLine config={pair} />)).toContain(
    "Direct peers can see each other’s IP.",
  );
  expect(
    renderToStaticMarkup(<RoomFactsLine config={roomConfiguration("blind")} />),
  ).toContain("signaling.p2party.com");
});
