import { afterEach, describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import {
  NO_ROOM_CALL,
  type RoomCallKind,
  type RoomCallState,
} from "@p2party/rooms";
import { RoomCallPlayers } from "../src/components/room/RoomCall";
import {
  RINGTONE_NOTES,
  RINGTONE_PHRASE_MS,
  callRingtone,
  midiToHz,
} from "../src/components/room/callRingtone";
import { roomAudioEqualizer } from "../src/components/room/callAudioPipeline";
import {
  allRecipientsDeclined,
  callOfferKey,
  pendingAutoAcceptOffers,
  pruneOfferKeys,
  shouldRingForOffers,
} from "../src/components/room/callInvitationState";
import type { RoomView } from "../src/lib/roomView";

class FakeGainNode {
  gain = {
    value: 1,
    setValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  };
  connect() {}
  disconnect() {}
}

class FakeCompressorNode {
  threshold = { value: 0 };
  knee = { value: 0 };
  ratio = { value: 0 };
  attack = { value: 0 };
  release = { value: 0 };
  connect() {}
  disconnect() {}
}

class FakeFilterNode {
  type = "lowpass";
  frequency = { setValueAtTime: () => {} };
  connect() {}
  disconnect() {}
}

class FakeOscillatorNode {
  type: OscillatorType = "sine";
  frequency = { setValueAtTime: () => {} };
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  connect() {}
  disconnect() {}
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = "running";
  currentTime = 0;
  destination = {};
  options: AudioContextOptions | undefined;
  oscillators: FakeOscillatorNode[] = [];
  compressors: FakeCompressorNode[] = [];
  listeners = new Map<string, Set<() => void>>();

  constructor(options?: AudioContextOptions) {
    this.options = options;
    FakeAudioContext.instances.push(this);
  }
  createGain() {
    return new FakeGainNode();
  }
  createDynamicsCompressor() {
    const c = new FakeCompressorNode();
    this.compressors.push(c);
    return c;
  }
  createBiquadFilter() {
    return new FakeFilterNode();
  }
  createOscillator() {
    const o = new FakeOscillatorNode();
    this.oscillators.push(o);
    return o;
  }
  createMediaStreamSource() {
    return { connect() {}, disconnect() {} };
  }
  addEventListener(type: string, cb: () => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }
  removeEventListener(type: string, cb: () => void) {
    this.listeners.get(type)?.delete(cb);
  }
  async resume() {
    this.state = "running";
  }
  async close() {
    this.state = "closed";
  }
}

function makeFakeSession(
  initial: Partial<RoomCallState> = {},
  supportsDecline = true,
) {
  const state: RoomCallState = { ...NO_ROOM_CALL, ...initial };
  const listeners = new Set<() => void>();
  const listeningSet = new Set<string>();
  const receivingBlocked = new Set<string>();

  return {
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    snapshot: () => state,
    listening: (kind: RoomCallKind, peer: string) =>
      listeningSet.has(`${peer}/${kind}`),
    setListening: (kind: RoomCallKind, peer: string, on: boolean) => {
      if (on) listeningSet.add(`${peer}/${kind}`);
      else listeningSet.delete(`${peer}/${kind}`);
      for (const cb of listeners) cb();
    },
    receiving: (kind: RoomCallKind, peer?: string) =>
      !receivingBlocked.has(`${peer ?? ""}/${kind}`),
    setReceiving: () => {},
    setEnabled: async () => {},
    setPlaying: () => {},
    bindPlayback: () => undefined,
    voiceLevel: () => undefined,
    cameraPreview: undefined,
    ...(supportsDecline && {
      decline: () => {},
      declined: () => false,
    }),
  } as unknown as NonNullable<RoomView["calls"]>["session"];
}

const originalAudioContext = globalThis.AudioContext;

afterEach(() => {
  callRingtone.stop();
  FakeAudioContext.instances = [];
  globalThis.AudioContext = originalAudioContext;
});

describe("8-bit ringtone and audio equalizer", () => {
  test("pure-data ringtone defines a valid 8-bit melody and starts/stops oscillators", () => {
    globalThis.AudioContext =
      FakeAudioContext as unknown as typeof AudioContext;
    expect(RINGTONE_NOTES.length).toBeGreaterThan(8);
    expect(midiToHz(69)).toBeCloseTo(440, 5);
    for (const note of RINGTONE_NOTES) {
      expect(note.start + note.duration).toBeLessThanOrEqual(
        RINGTONE_PHRASE_MS / 1000,
      );
      expect(["lead", "bass"]).toContain(note.voice);
    }

    callRingtone.start();
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(FakeAudioContext.instances[0].options).toEqual({
      latencyHint: "interactive",
    });
    expect(FakeAudioContext.instances[0].oscillators.length).toBe(
      RINGTONE_NOTES.length,
    );
    expect(
      FakeAudioContext.instances[0].oscillators.every((o) => o.started),
    ).toBe(true);

    callRingtone.stop();
    expect(
      FakeAudioContext.instances[0].oscillators.every((o) => o.stopped),
    ).toBe(true);
  });

  test("a ring that waited for a gesture plays one phrase, and the next call opens its own context", async () => {
    // Suspended until the visitor touches the page, as browsers start it.
    class Suspended extends FakeAudioContext {
      state: AudioContextState = "suspended";
      waiting: (() => void)[] = [];
      resume() {
        return new Promise<void>((resolve) =>
          this.waiting.push(() => {
            this.state = "running";
            resolve();
          }),
        );
      }
    }
    globalThis.AudioContext = Suspended as unknown as typeof AudioContext;
    const timers = globalThis.setInterval;
    let cycle = () => {};
    globalThis.setInterval = ((callback: () => void) => {
      cycle = callback;
      return 0;
    }) as unknown as typeof setInterval;
    try {
      callRingtone.start();
      // Unanswered for five more cycles: each asks the context to resume.
      for (let i = 0; i < 5; i++) cycle();
      const ctx = FakeAudioContext.instances[0] as Suspended;
      expect(ctx.waiting.length).toBe(6);
      expect(ctx.oscillators.length).toBe(0);
      for (const allow of ctx.waiting.splice(0)) allow();
      await Promise.resolve();
      await Promise.resolve();
      expect(ctx.oscillators.length).toBe(RINGTONE_NOTES.length);

      callRingtone.stop();
      expect(ctx.state).toBe("closed");
      callRingtone.start();
      expect(FakeAudioContext.instances.length).toBe(2);
    } finally {
      globalThis.setInterval = timers;
    }
  });

  test("audio equalizer uses interactive latency and dual dynamics compressors", () => {
    globalThis.AudioContext =
      FakeAudioContext as unknown as typeof AudioContext;
    const track = roomAudioEqualizer.attach({} as MediaStream);
    expect(track).not.toBeNull();
    expect(track!.running).toBe(true);
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.options).toEqual({ latencyHint: "interactive" });
    expect(ctx.compressors.length).toBe(2);
    track!.dispose();
  });
});

describe("call invitation state and UI", () => {
  test("auto-accepts other peers once accepted unless toggled off", () => {
    const offers = [
      { peer: "peer-a", kind: "audio" as const },
      { peer: "peer-b", kind: "audio" as const },
    ];
    const baseOpts = {
      isSending: () => false,
      isReceiving: () => true,
      isListening: (_kind: RoomCallKind, peer: string) => peer === "peer-a",
      rejected: new Set<string>(),
      manuallyStopped: new Set<string>(),
    };

    expect(
      pendingAutoAcceptOffers(offers, { ...baseOpts, autoAccept: true }),
    ).toEqual([{ peer: "peer-b", kind: "audio" }]);

    expect(
      pendingAutoAcceptOffers(offers, { ...baseOpts, autoAccept: false }),
    ).toEqual([]);
  });

  test("rejected initial call prunes when ended and comes back without ringing", () => {
    const offerA = [{ peer: "peer-a", kind: "audio" as const }];
    const rejected = new Set<string>([callOfferKey("peer-a", "audio")]);

    expect(
      shouldRingForOffers(offerA, {
        ringSuppressed: true,
        autoAccept: false,
        isSending: () => false,
        isReceiving: () => true,
        isListening: () => false,
        rejected,
        manuallyStopped: new Set(),
      }),
    ).toBe(false);

    const pruned = pruneOfferKeys(rejected, []);
    expect(pruned.size).toBe(0);

    expect(
      shouldRingForOffers(offerA, {
        ringSuppressed: true,
        autoAccept: false,
        isSending: () => false,
        isReceiving: () => true,
        isListening: () => false,
        rejected: pruned,
        manuallyStopped: new Set(),
      }),
    ).toBe(false);
  });

  test("RoomCallPlayers renders Listen, Decline, and Auto-accept toggle", () => {
    const session = makeFakeSession({
      offers: [{ peer: "peer-a", kind: "audio" }],
    });
    const html = renderToString(
      <RoomCallPlayers
        session={session}
        members={[
          { id: "self", name: "You", you: true },
          { id: "peer-a", name: "Alice", you: false },
        ]}
        report={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Listen · Alice"');
    expect(html).toContain('aria-label="Decline call · Alice"');
    expect(html).toContain('aria-label="Auto-accept new peers (off)"');
  });

  test("Decline is hidden until the SDK supports explicit declines", () => {
    const session = makeFakeSession(
      { offers: [{ peer: "peer-a", kind: "audio" }] },
      false,
    );
    const html = renderToString(
      <RoomCallPlayers
        session={session}
        members={[
          { id: "self", name: "You", you: true },
          { id: "peer-a", name: "Alice", you: false },
        ]}
        report={() => {}}
      />,
    );
    expect(html).not.toContain('aria-label="Decline call · Alice"');
  });

  test("allRecipientsDeclined returns true only once every recipient declined every active medium", () => {
    const peers = [{ id: "peer-a" }, { id: "peer-b" }];
    const declined = new Set<string>([callOfferKey("peer-a", "audio")]);

    expect(
      allRecipientsDeclined(
        peers,
        ["audio"],
        (kind, peer) => declined.has(callOfferKey(peer, kind)),
        () => 0,
      ),
    ).toBe(false);

    declined.add(callOfferKey("peer-b", "audio"));
    expect(
      allRecipientsDeclined(
        peers,
        ["audio"],
        (kind, peer) => declined.has(callOfferKey(peer, kind)),
        () => 0,
      ),
    ).toBe(true);

    // Still sending to someone -> do not close
    expect(
      allRecipientsDeclined(
        peers,
        ["audio"],
        (kind, peer) => declined.has(callOfferKey(peer, kind)),
        () => 1,
      ),
    ).toBe(false);

    // Alone in room -> do not auto-close
    expect(
      allRecipientsDeclined(
        [],
        ["audio"],
        () => true,
        () => 0,
      ),
    ).toBe(false);
  });
});
