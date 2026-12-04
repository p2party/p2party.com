import { expect, test } from "bun:test";
import { generateContactSigningKey } from "p2party/session";
import { nativeContactProvider } from "../src/protocol/contactSigning";
import { resolveRoomLookup } from "../src/hooks/useRoomLookup";
import { roomConfiguration } from "../src/lib/roomConnection";
import {
  readOperators,
  operatorFields,
} from "../src/lib/introductionOperators";
import {
  createRollingSigner,
  type RollingSigner,
} from "../src/lib/rollingGroupKeys";
import { hex } from "../src/lib/volunteerChannels";
import {
  groupEntryLink,
  groupLookupBinding,
  newGroupEntry,
  protectGroupEntry,
  readGroupEntry,
  type GroupEntry,
} from "../src/lib/groupIntroduction";
import { MAX_BLIND_GROUP_CODE } from "../src/lib/privateGroupInviteRoute";
import {
  signRoomLookup,
  verifyRoomLookup,
} from "../src/lib/roomLookupAuthority";
import fixture from "./fixtures/room-lookup-directory.json";
import {
  confirmedIntroductionUrls,
  introducedLookupUrls,
  previewIntroductionLookup,
  roomLookupHints,
  selectRoomLookup,
  verifyLookupDirectory,
  type LookupHint,
  type SignedRoomLookup,
  type RoomLookupPolicy,
} from "../src/lib/roomLookup";

test("a cold hosted join discloses a fallback; a member path or a disabled lookup has none", async () => {
  const cold = roomConfiguration("blind");
  const policy = { mode: "auto" as const, hints: [] };
  const preview = previewIntroductionLookup(cold, policy)!;
  expect(preview.name).toBe("p2party");
  expect((await resolveRoomLookup(cold, policy)).selected).toBeUndefined();
  for (const config of [
    roomConfiguration("exchange"),
    { ...cold, lookup: false },
  ])
    expect(previewIntroductionLookup(config, policy)).toBeUndefined();
  expect(previewIntroductionLookup(cold, { mode: "never" })).toBeUndefined();
  // An aborted signal makes any accidental directory request fail this test.
  for (const stores of [[], ["https://unrelated.test"]])
    expect(
      await confirmedIntroductionUrls(preview, stores, AbortSignal.abort()),
    ).toEqual([]);
});

test("the lookup role must belong to the disclosed origin, key, store and address", async () => {
  const [entry] = await verifyLookupDirectory(fixture.documents, fixture.now);
  const [hint] = roomLookupHints([entry]);
  const preview = { ...hint, store: entry.roles.introduce!.url };
  expect(introducedLookupUrls(preview, entry)).toEqual([hint.url]);
  for (const changed of [
    { ...preview, key: "another operator key" },
    { ...preview, origin: "https://different.test" },
    { ...preview, store: "https://different.test" },
    { ...preview, name: "different operator" },
    { ...preview, url: "stun:different.test:3478" },
    // The signed role names a different hostname. Without a local binding
    // between those hosts it cannot be used as an already-contacted endpoint.
    { ...preview, url: undefined },
  ])
    expect(introducedLookupUrls(changed, entry)).toEqual([]);
});

test("split introductions use the disclosed signed primary endpoint only after its store was used", async () => {
  const pair = (
    await verifyLookupDirectory(fixture.documents, fixture.now)
  ).slice(0, 2);
  const fields = pair.map((entry, index) =>
    operatorFields({
      name: entry.operator.name,
      origin: entry.origin,
      key: entry.operator.key,
      store: entry.roles.introduce!.url,
      ...(index === 0 && { lookup: entry.roles.lookup!.urls[0] }),
    }),
  );
  const operators = readOperators(fields);
  const preview = previewIntroductionLookup(
    roomConfiguration("blind", { service: { kind: "operators", operators } }),
    { mode: "auto", hints: [] },
  )!;
  expect(preview.url).toBe(pair[0].roles.lookup!.urls[0]);
  expect(operators.map(operatorFields)).toEqual(fields);
  const stores = operators.map(({ store }) => store);
  const signal = AbortSignal.abort();
  expect(
    await confirmedIntroductionUrls(preview, stores, signal, pair),
  ).toEqual([preview.url!]);
  expect(
    await confirmedIntroductionUrls(preview, [stores[1]], signal, pair),
  ).toEqual([]);
  expect(
    await confirmedIntroductionUrls(preview, stores, signal, [pair[1]]),
  ).toEqual([]);
  expect(
    await confirmedIntroductionUrls(
      { ...preview, url: pair[1].roles.lookup!.urls[0] },
      stores,
      signal,
      pair,
    ),
  ).toEqual([]);
  expect(() =>
    readOperators([
      [...fields[0].slice(0, 4), "https://different.test"],
      fields[1],
    ]),
  ).toThrow();
});

async function edSigner(): Promise<RollingSigner> {
  const keys = (await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  return {
    identity: hex(
      new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)),
    ),
    sign: async (bytes) =>
      hex(
        new Uint8Array(
          await crypto.subtle.sign(
            "Ed25519",
            keys.privateKey,
            Uint8Array.from(bytes),
          ),
        ),
      ),
  };
}
const testHint: LookupHint = {
  origin: "https://lookup.test",
  name: "Lookup",
  key: "ed25519." + "A".repeat(43),
  url: "stun:lookup.test:3478",
};
test("one-use links can carry the coordinator's signed policy without transferable admission rights", async () => {
  const signer = await edSigner();
  const entry = newGroupEntry("a".repeat(32), signer.identity, false);
  entry.service = {
    kind: "custom",
    origins: ["https://alpha.test", "https://beta.test"],
    windowMs: 500,
  };
  const policy = { mode: "never" } as const;
  entry.lookup = await signRoomLookup(
    signer,
    groupLookupBinding(entry),
    policy,
    (lookup) => groupEntryLink({ ...entry, lookup }).length,
    MAX_BLIND_GROUP_CODE,
  );
  const guest = readGroupEntry(groupEntryLink(entry));
  expect(guest.authority).toBeUndefined();
  expect(guest.lookup?.policy).toEqual(policy);
  await verifyRoomLookup(
    guest.coordinator,
    groupLookupBinding(guest),
    guest.lookup!,
  );
});
test("a standalone carrier and its same-tab restore retain the signed original room exclusions", async () => {
  const config = roomConfiguration("exchange");
  const policy: RoomLookupPolicy = {
    mode: "auto",
    hints: [testHint],
    exclude: [{ origin: "https://intro.test", key: testHint.key }],
  };
  expect((await resolveRoomLookup(config, policy)).selected).toBeUndefined();
  expect(
    (
      await resolveRoomLookup(config, undefined, false, {
        policy,
        selected: testHint,
      })
    ).selected,
  ).toBeUndefined();
  expect(
    (
      await resolveRoomLookup(config, undefined, false, {
        policy: { mode: "never" },
        selected: testHint,
      })
    ).selected,
  ).toBeUndefined();
  expect(
    (await resolveRoomLookup(config, { mode: "pin", hint: testHint })).selected,
  ).toEqual(testHint);
});
async function signedEntry(signer: RollingSigner) {
  const entry: GroupEntry = await protectGroupEntry(
    newGroupEntry("a".repeat(32), signer.identity, true),
    "b".repeat(128),
    "c".repeat(128),
    undefined,
    true,
  );
  const link = (lookup?: SignedRoomLookup) =>
    groupEntryLink({ ...entry, authority: { ...entry.authority!, lookup } });
  const sign = (policy: RoomLookupPolicy) =>
    signRoomLookup(
      signer,
      groupLookupBinding(entry),
      policy,
      (lookup) => link(lookup).length,
      MAX_BLIND_GROUP_CODE,
    );
  return { entry, link, sign };
}
for (const suite of ["Ed25519", "ML-DSA-65", "SLH-DSA-SHA2-192s"] as const) {
  test(
    suite +
      " room authority signs a portable lookup without changing empty default invitations",
    async () => {
      const signer =
        suite === "Ed25519"
          ? await edSigner()
          : await createRollingSigner({
              contact: await generateContactSigningKey(
                suite,
                await nativeContactProvider(),
              ),
            });
      const { entry, link, sign } = await signedEntry(signer);
      expect(link(await sign({ mode: "auto", hints: [] }))).toBe(
        groupEntryLink(entry),
      );
      const policy: RoomLookupPolicy = {
        mode: "pin",
        hint: testHint,
        exclude: [
          {
            origin: "https://introduce.test",
            store: "https://store.test",
            key: testHint.key,
          },
        ],
      };
      const wire = link(await sign(policy));
      expect(wire.length).toBeLessThan(MAX_BLIND_GROUP_CODE);
      const parsed = readGroupEntry(wire);
      const lookup = parsed.authority!.lookup!;
      expect(lookup.policy).toEqual(policy);
      await verifyRoomLookup(
        parsed.coordinator,
        groupLookupBinding(parsed),
        lookup,
      );
      await expect(
        verifyRoomLookup(
          parsed.coordinator,
          groupLookupBinding({ ...parsed, recovery: false }),
          lookup,
        ),
      ).rejects.toThrow();
      await expect(
        verifyRoomLookup(parsed.coordinator, groupLookupBinding(parsed), {
          ...lookup,
          policy: {
            mode: "pin",
            hint: { ...testHint, url: "stun:different.test" },
          },
        }),
      ).rejects.toThrow();
    },
    60_000,
  );
}

test("encoded Unicode hints fit the original QR byte budget and a never policy survives copy", async () => {
  const signer = await edSigner();
  const { link, sign } = await signedEntry(signer);
  const hints = Array.from({ length: 8 }, (_, i) => ({
    ...testHint,
    name: "山".repeat(78) + i,
    url: "stun:lookup" + i + ".test",
  }));
  const signed = await sign({ mode: "auto", hints });
  expect(signed?.policy.mode).toBe("auto");
  if (signed?.policy.mode !== "auto") throw Error("no lookup policy");
  expect(signed.policy.hints.length).toBeGreaterThan(0);
  expect(signed.policy.hints.length).toBeLessThan(hints.length);
  expect(link(signed).length).toBeLessThanOrEqual(2331);
  const disabled = readGroupEntry(link(await sign({ mode: "never" })));
  expect(disabled.authority?.lookup?.policy).toEqual({ mode: "never" });
  await verifyRoomLookup(
    disabled.coordinator,
    groupLookupBinding(disabled),
    disabled.authority!.lookup!,
  );
});

test("a verified introduction origin excludes the same key at other origins", async () => {
  const entries = await verifyLookupDirectory(fixture.documents, fixture.now);
  const secondary = fixture.introductions[1];
  const cached = roomLookupHints(entries).reverse();
  const candidates = cached.filter(
    (h) => h.key === secondary.key || h.url.includes("lookup.secondary.test"),
  );
  for (const hint of candidates)
    expect(
      selectRoomLookup(
        { mode: "pin", hint },
        cached,
        [{ origin: secondary.origin }],
        [],
      ),
    ).toBeUndefined();
  // An unverified invitation cannot attach its claimed key to this HTTPS origin.
  const genuine = cached.find((h) => h.name === "alpha")!;
  const forged = { ...genuine, origin: secondary.origin };
  expect(
    selectRoomLookup(
      { mode: "auto", hints: [forged, genuine] },
      [],
      [{ origin: secondary.origin }],
      [],
      () => 0,
    ),
  ).toEqual(genuine);
});

test("50 sessions opening one invitation disclose only eligible lookup routes", async () => {
  const entries = await verifyLookupDirectory(fixture.documents, fixture.now);
  expect(entries.map((d) => d.origin)).not.toContain(
    "https://tampered.operator.test",
  );
  expect(entries).toHaveLength(fixture.documents.length - 4);
  const hints = roomLookupHints(entries);
  const introductions = fixture.introductions;
  const policy = { mode: "auto" as const, hints };
  const seen = new Set<string>();
  const blocked = fixture.operatorAliases.filter((x) =>
    ["primary", "secondary"].includes(x.id),
  );
  // Pass only the fixture's known common ownership. The browser cannot infer
  // that unrelated keys and HTTPS origins have the same human administrator.
  for (const seed of fixture.sessions) {
    let offset = 0;
    const draw = (length: number) =>
      Number.parseInt(seed.slice(offset++ * 4, offset * 4), 16) % length;
    const selected = selectRoomLookup(
      policy,
      [],
      introductions,
      fixture.operatorAliases,
      draw,
    );
    expect(selected).toBeDefined();
    const endpoint = selected!;
    const host = new URL(endpoint.url.replace(/^stuns?:/u, "https://"))
      .hostname;
    expect(
      blocked.some(
        (x) =>
          x.keys.includes(endpoint.key) ||
          x.origins.includes(endpoint.origin) ||
          x.hosts.includes(host),
      ),
    ).toBe(false);
    seen.add(endpoint.url);
  }
  expect(seen.size).toBe(5);
  const none = { mode: "auto" as const, hints: [] };
  expect(
    selectRoomLookup(none, [], introductions, fixture.operatorAliases),
  ).toBeUndefined();
  expect(
    selectRoomLookup(
      { mode: "never" },
      hints,
      introductions,
      fixture.operatorAliases,
    ),
  ).toBeUndefined();
  const excluded = hints.find((hint) => hint.key === introductions[0].key)!;
  expect(
    selectRoomLookup(
      { mode: "pin", hint: excluded },
      hints,
      introductions,
      fixture.operatorAliases,
    ),
  ).toBeUndefined();
  const eligible = hints.find((hint) => hint.name === "alpha")!;
  expect(
    selectRoomLookup(
      { mode: "pin", hint: eligible },
      hints,
      introductions,
      fixture.operatorAliases,
    ),
  ).toEqual(eligible);
  // During a quiet return only an already approved exact route may be used.
  const allowed = (hint: LookupHint) =>
    hint.url === eligible.url && hint.origin === eligible.origin;
  expect(
    selectRoomLookup(
      policy,
      [],
      introductions,
      fixture.operatorAliases,
      () => 0,
      allowed,
    ),
  ).toEqual(eligible);
  expect(
    selectRoomLookup(
      policy,
      [],
      introductions,
      fixture.operatorAliases,
      () => 0,
      () => false,
    ),
  ).toBeUndefined();
});
