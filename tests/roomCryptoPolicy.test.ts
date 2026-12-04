import { describe, expect, test } from "bun:test";
import {
  namedRoomCryptoEnabled,
  roomCryptoEnabled,
} from "../src/lib/inviteProblems";
import release from "../src/content/crypto-policy.json";

const room = {
  wireVersion: 4,
  authMode: "pin",
  pqMode: "hybrid-mlkem768",
} as const;
describe("a room keeps its authenticated suite", () => {
  test("named rooms require the authenticated message suite and strongest handshake", () => {
    const strongest = {
      ...room,
      version: 2,
      pqMode: "hybrid-mlkem1024",
      messageSuite: "mlkem1024-hqc5-v510-v1",
    };
    expect(namedRoomCryptoEnabled(strongest)).toBe(true);
    for (const change of [
      { version: 1 },
      { messageSuite: undefined },
      { messageSuite: "other" },
      { pqMode: "hybrid-mlkem768" },
    ])
      expect(namedRoomCryptoEnabled({ ...strongest, ...change })).toBe(false);
  });

  test("the release accepts all three reviewed hybrid parameters", () => {
    for (const pqMode of [
      "hybrid-mlkem512",
      "hybrid-mlkem768",
      "hybrid-mlkem1024",
    ] as const)
      expect(roomCryptoEnabled({ ...room, pqMode })).toBe(true);
  });
  test("retiring Ed25519 stops blind bootstrap but permits rooms with permitted signing identities", () => {
    const allowed = { ...release.room, identity: ["ML-DSA-65"] };
    expect(roomCryptoEnabled(room, allowed)).toBe(true);
    expect(roomCryptoEnabled(room, allowed, "Ed25519")).toBe(false);
    expect(roomCryptoEnabled(room, allowed, "ML-DSA-65")).toBe(true);
  });
  test("one parameter set can be retired independently", () => {
    const allowed = {
      ...release.room,
      hybridSuites: ["hybrid-mlkem512", "hybrid-mlkem1024"],
    };
    expect(roomCryptoEnabled(room, allowed)).toBe(false);
    expect(
      roomCryptoEnabled({ ...room, pqMode: "hybrid-mlkem1024" }, allowed),
    ).toBe(true);
  });
  test("a retired shared identity, key exchange or PIN authenticator stops the affected rooms", () => {
    for (const field of [
      "identity",
      "keyAgreement",
      "pinAuthentication",
    ] as const)
      expect(roomCryptoEnabled(room, { ...release.room, [field]: [] })).toBe(
        false,
      );
    expect(
      roomCryptoEnabled(
        { ...room, authMode: "nopin" },
        { ...release.room, pinAuthentication: [] },
      ),
    ).toBe(true);
    expect(
      roomCryptoEnabled({
        ...room,
        pqMode: "unknown",
      }),
    ).toBe(false);
  });
});
