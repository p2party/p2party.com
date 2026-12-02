import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PrivateGroupSharing } from "../src/components/PrivateGroupSharing";
import {
  roomConfiguration,
  type PrivateOptions,
} from "../src/lib/roomConnection";

function sharing(config: PrivateOptions, options = {}) {
  return renderToStaticMarkup(
    <PrivateGroupSharing
      config={config}
      restrictDirect={false}
      offline={false}
      namedRoom={false}
      paid={false}
      id='recipients'
      {...options}
    />,
  );
}

test("a hosted invite explains who can match the pair and where group content goes", () => {
  const view = sharing(roomConfiguration("blind"));
  expect(view).toContain("match the two visits");
  expect(view).toContain("sign and share");
  expect(view).toContain("STUN");
  expect(view).not.toContain("Hazel");
  expect(sharing(roomConfiguration("blind"), { paid: true })).toContain(
    "Validators publish",
  );
});

test("hand-carried offers and recovery name only the enabled services", () => {
  const offline = roomConfiguration("exchange", { lookup: false });
  const view = sharing(offline, { offline: true, restrictDirect: true });
  expect(view).toContain("person you invite");
  expect(view).toContain("sends no introductions or address lookups");
  expect(view).not.toContain("Loading p2party.com");
  expect(view).not.toContain("introduction servers");
  const recover = sharing({ ...offline, recovery: "blind" });
  expect(recover).toContain("reconnection servers");
  expect(recover).toContain("sends no STUN requests");
  expect(recover).not.toContain("sends no introductions");
});

test("custom stores, hosted recovery and an existing named room appear independently", () => {
  const config = roomConfiguration("blind", {
    recovery: "peers",
    service: {
      kind: "custom",
      origins: ["https://alpha.example:9443", "https://beta.example"],
      windowMs: 500,
    },
  });
  const view = sharing(config);
  expect(view).toContain("alpha.example:9443");
  expect(view).toContain("beta.example");
  expect(view).not.toContain("booking service");
  expect(view).not.toContain("Named-room signaling");
  const recovery = sharing(
    { ...config, recovery: "blind" },
    { namedRoom: true },
  );
  expect(recovery).toContain("reconnection servers");
  expect(recovery).toContain("Named-room signaling");
});
