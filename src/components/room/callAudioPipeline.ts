/**
 * Low-latency Web Audio pipeline for incoming call audio.
 *
 * Routes WebRTC MediaStreams through an interactive AudioContext with a
 * per-peer dynamics compressor and a shared master limiter/leveler so:
 * 1. Audio output bypasses <audio> element buffering for single-digit ms
 *    hardware output latency.
 * 2. All peers' volumes are equalized regardless of individual mic gain.
 */

export interface EqualizedAudioTrack {
  /** Whether Web Audio is actively running and outputting this stream. */
  readonly running: boolean;
  /** Resume the underlying AudioContext (call from a user gesture if suspended). */
  resume: () => Promise<boolean>;
  /** Disconnect and release this peer's audio nodes. */
  dispose: () => void;
}

class RoomAudioEqualizer {
  private context: AudioContext | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  private ensureBus(): {
    context: AudioContext;
    destination: AudioNode;
  } | null {
    if (this.context && this.masterCompressor && this.masterGain) {
      return { context: this.context, destination: this.masterCompressor };
    }
    const Ctor =
      globalThis.AudioContext ??
      (
        globalThis as typeof globalThis & {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor({ latencyHint: "interactive" });
      const master = ctx.createDynamicsCompressor();
      master.threshold.value = -14;
      master.knee.value = 12;
      master.ratio.value = 8;
      master.attack.value = 0.002;
      master.release.value = 0.12;

      const gain = ctx.createGain();
      gain.gain.value = 1;

      master.connect(gain);
      gain.connect(ctx.destination);

      this.context = ctx;
      this.masterCompressor = master;
      this.masterGain = gain;
      return { context: ctx, destination: master };
    } catch {
      return null;
    }
  }

  attach(
    stream: MediaStream,
    onStateChange?: (running: boolean) => void,
  ): EqualizedAudioTrack | null {
    const bus = this.ensureBus();
    if (!bus) return null;
    const { context, destination } = bus;

    let source: MediaStreamAudioSourceNode;
    let peerCompressor: DynamicsCompressorNode;
    let peerGain: GainNode;
    try {
      source = context.createMediaStreamSource(stream);
      peerCompressor = context.createDynamicsCompressor();
      // Per-peer leveling: brings quiet mics up gently and tames loud peaks.
      peerCompressor.threshold.value = -24;
      peerCompressor.knee.value = 18;
      peerCompressor.ratio.value = 6;
      peerCompressor.attack.value = 0.003;
      peerCompressor.release.value = 0.15;

      peerGain = context.createGain();
      peerGain.gain.value = 1.25;

      source.connect(peerCompressor);
      peerCompressor.connect(peerGain);
      peerGain.connect(destination);
    } catch {
      return null;
    }

    let disposed = false;
    const notify = () => {
      if (!disposed) onStateChange?.(context.state === "running");
    };
    context.addEventListener("statechange", notify);
    if (context.state !== "running") {
      void context
        .resume()
        .then(notify)
        .catch(() => {});
    }

    return {
      get running() {
        return !disposed && context.state === "running";
      },
      async resume() {
        if (disposed) return false;
        try {
          await context.resume();
          notify();
          return context.state === "running";
        } catch {
          return false;
        }
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        context.removeEventListener("statechange", notify);
        try {
          source.disconnect();
          peerCompressor.disconnect();
          peerGain.disconnect();
        } catch {
          // Ignore already disconnected nodes.
        }
      },
    };
  }
}

export const roomAudioEqualizer = new RoomAudioEqualizer();
