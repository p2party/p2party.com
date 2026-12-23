import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RoomConnectionChoice } from "../src/components/RoomFacts";
import {
  offlineTextPreference,
  onRoomConnection,
  selectOfflineText,
  selectVolunteerText,
  volunteerTextPreference,
} from "../src/lib/roomConnection";

test("Settings explains hosted text delivery and separate opt-in browser storage", () => {
  const html = renderToStaticMarkup(<RoomConnectionChoice />);
  expect(html).toMatch(/<input[^>]*-delivery"[^>]* checked=""/u);
  expect(html).not.toMatch(/<input[^>]*-volunteer"[^>]* checked=""/u);
  expect(html.match(/up to 24 hours/g)).toHaveLength(2);
  for (const phrase of [
    "validator-1.p2party.com and validator-2.p2party.com",
    "IPs, timing",
    "length of each unpadded record",
    "public encrypted feed",
    "same room identity",
    "each reachable server deletes its copy immediately",
    "link your IP to the copy you ask to delete",
    "live delivery receipt",
    "8 MiB",
    "only to room members who reconnect",
    "next public sync after deletion",
  ])
    expect(html).toContain(phrase);
  expect(
    renderToStaticMarkup(<RoomConnectionChoice consentOnly />),
  ).not.toContain("Volunteer to relay");
});

test("turning off text storage also stops volunteering, even with blocked storage", () => {
  const saved = new Map<string, string>();
  let blocked = false;
  const storage = {
    getItem(name: string) {
      if (blocked) throw Error("Storage blocked");
      return saved.get(name) ?? null;
    },
    setItem(name: string, value: string) {
      if (blocked) throw Error("Storage blocked");
      saved.set(name, value);
    },
  };
  const page = new EventTarget();
  const previous = ["window", "localStorage"].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  Object.defineProperty(globalThis, "window", {
    value: page,
    configurable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
  });
  const changed = (key: string | null) =>
    page.dispatchEvent(Object.assign(new Event("storage"), { key }));
  const choices = () => [offlineTextPreference(), volunteerTextPreference()];
  let latest: boolean[] = [];
  const stop = onRoomConnection(() => {
    latest = choices();
  });
  try {
    expect(choices()).toEqual([true, false]);
    selectVolunteerText(true);
    expect(latest).toEqual([true, true]);
    const volunteer = [...saved.keys()][0]!;
    saved.set(volunteer, "off");
    changed(volunteer);
    expect(latest).toEqual([true, false]);
    for (blocked of [false, true]) {
      selectVolunteerText(true);
      expect(latest).toEqual([true, true]);
      selectOfflineText(false);
      expect(latest).toEqual([false, false]);
      selectVolunteerText(true);
      expect(choices()).toEqual([false, false]);
      selectOfflineText(true);
      expect(choices()).toEqual([true, false]);
    }
  } finally {
    changed(null);
    stop();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
