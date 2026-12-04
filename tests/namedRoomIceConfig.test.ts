import { directIceConfiguration } from "p2party/session";
import { expect, test } from "bun:test";
import {
  DEFAULT_STUN_URLS,
  roomIceConfig,
  roomConfiguration,
} from "../src/lib/roomConnection";

test("rooms ignore saved relay endpoints and retain STUN lookups", () => {
  expect(
    directIceConfiguration(
      roomIceConfig([...DEFAULT_STUN_URLS, "turns:old.example:443"]),
    ).iceServers,
  ).toEqual([{ urls: DEFAULT_STUN_URLS }]);
  expect(
    directIceConfiguration(roomIceConfig(["turn:old.example:3478"])).iceServers,
  ).toEqual([]);
  expect(roomIceConfig([]).iceServers).toEqual([]);
});

test("discovery and recovery are independent choices on the same direct transport", () => {
  expect(roomConfiguration("named", "immediate")).toEqual({
    discovery: "named",
    transport: { hostedRelay: true },
  });
  expect(roomConfiguration("named", "scheduled").transport).toEqual({
    directOnly: true,
  });
  expect(roomConfiguration("blind").recovery).toBe("blind");
  expect(roomConfiguration("exchange").recovery).toBe("peers");
  expect(
    roomConfiguration("exchange", { recovery: "blind", inviterOnly: true }),
  ).toMatchObject({
    directOnly: true,
    recovery: "blind",
    inviterOnly: true,
  });
});
