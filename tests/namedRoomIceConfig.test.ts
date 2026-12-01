import { expect, test } from "bun:test";
import {
  DEFAULT_STUN_URLS,
  namedRoomIceConfig,
} from "../src/lib/roomConnection";

test("relay-only connections omit standalone STUN lookups and preserve configured TURN services", () => {
  const turn = ["turn:relay.example:3478", "turns:relay.example:443"];
  const all = [...DEFAULT_STUN_URLS, ...turn];
  expect(namedRoomIceConfig(all, false).iceServers).toEqual([{ urls: all }]);
  expect(namedRoomIceConfig(all, true).iceServers).toEqual([{ urls: turn }]);
  expect(namedRoomIceConfig(DEFAULT_STUN_URLS, true).iceServers).toEqual([]);
  expect(namedRoomIceConfig([], false).iceServers).toEqual([]);
});
