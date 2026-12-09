/**
 * Pure-data 8-bit chiptune ringtone synthesizer.
 * Zero external audio assets: composed from note/duration/voice tables and
 * rendered with Web Audio API oscillators (square lead + triangle bass).
 */

export interface RingtoneNote {
  /** MIDI note number (e.g. 69 = A4 = 440 Hz). */
  midi: number;
  /** Start offset within the phrase, in seconds. */
  start: number;
  /** Duration of the note, in seconds. */
  duration: number;
  /** Voice role: bright 8-bit square lead or warm triangle bass. */
  voice: "lead" | "bass";
  /** Relative gain (0..1). */
  gain?: number;
}

export const midiToHz = (midi: number): number =>
  440 * Math.pow(2, (midi - 69) / 12);

/**
 * A memorable, upbeat 8-bit ring motif in C major (E5-G5-B5-D6 / C6-A5-G5-E5 /
 * G5-A5-C6-E6-D6) with a gentle triangle bass accompaniment.
 */
export const RINGTONE_NOTES: readonly RingtoneNote[] = [
  // Lead arpeggio phrase (16th/8th chiptune feel at ~150 BPM, 0.10s grid)
  { midi: 76, start: 0.0, duration: 0.09, voice: "lead", gain: 0.16 }, // E5
  { midi: 79, start: 0.1, duration: 0.09, voice: "lead", gain: 0.17 }, // G5
  { midi: 83, start: 0.2, duration: 0.09, voice: "lead", gain: 0.18 }, // B5
  { midi: 86, start: 0.3, duration: 0.16, voice: "lead", gain: 0.19 }, // D6
  { midi: 84, start: 0.5, duration: 0.09, voice: "lead", gain: 0.18 }, // C6
  { midi: 81, start: 0.6, duration: 0.09, voice: "lead", gain: 0.17 }, // A5
  { midi: 79, start: 0.7, duration: 0.09, voice: "lead", gain: 0.16 }, // G5
  { midi: 76, start: 0.8, duration: 0.16, voice: "lead", gain: 0.17 }, // E5
  { midi: 79, start: 1.0, duration: 0.09, voice: "lead", gain: 0.17 }, // G5
  { midi: 81, start: 1.1, duration: 0.09, voice: "lead", gain: 0.18 }, // A5
  { midi: 84, start: 1.2, duration: 0.09, voice: "lead", gain: 0.19 }, // C6
  { midi: 88, start: 1.3, duration: 0.12, voice: "lead", gain: 0.2 }, // E6
  { midi: 86, start: 1.44, duration: 0.24, voice: "lead", gain: 0.18 }, // D6

  // Triangle bass foundation
  { midi: 48, start: 0.0, duration: 0.42, voice: "bass", gain: 0.18 }, // C3
  { midi: 57, start: 0.5, duration: 0.42, voice: "bass", gain: 0.18 }, // A3
  { midi: 53, start: 1.0, duration: 0.24, voice: "bass", gain: 0.18 }, // F3
  { midi: 55, start: 1.28, duration: 0.36, voice: "bass", gain: 0.18 }, // G3
];

export const RINGTONE_PHRASE_MS = 1750;
export const RINGTONE_CYCLE_MS = 3200;

class CallRingtonePlayer {
  private context: AudioContext | null = null;
  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private activeNodes = new Set<AudioNode>();
  private ringing = false;
  private unlockHandler: (() => void) | null = null;
  private lastPhraseAt = -Infinity;

  private ensureContext(): AudioContext | null {
    if (this.context) return this.context;
    const Ctor =
      globalThis.AudioContext ??
      (
        globalThis as typeof globalThis & {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.context = new Ctor({ latencyHint: "interactive" });
      return this.context;
    } catch {
      return null;
    }
  }

  private schedulePhrase(ctx: AudioContext) {
    if (ctx.state !== "running") return;
    // Every resume() asked for while the context was suspended resolves on
    // the first gesture. Only one of them plays the phrase.
    const now = performance.now();
    if (now - this.lastPhraseAt < RINGTONE_PHRASE_MS) return;
    this.lastPhraseAt = now;
    const base = ctx.currentTime + 0.015;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(3400, base);
    filter.connect(ctx.destination);
    this.activeNodes.add(filter);

    for (const note of RINGTONE_NOTES) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = note.voice === "lead" ? "square" : "triangle";
      osc.frequency.setValueAtTime(midiToHz(note.midi), base + note.start);

      const peak = note.gain ?? 0.16;
      const t0 = base + note.start;
      const tEnd = t0 + note.duration;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
      env.gain.setValueAtTime(peak * 0.82, Math.max(t0 + 0.012, tEnd - 0.025));
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(env);
      env.connect(note.voice === "lead" ? filter : ctx.destination);
      this.activeNodes.add(osc);
      this.activeNodes.add(env);

      osc.onended = () => {
        osc.disconnect();
        env.disconnect();
        this.activeNodes.delete(osc);
        this.activeNodes.delete(env);
      };
      osc.start(t0);
      osc.stop(tEnd + 0.01);
    }

    setTimeout(() => {
      filter.disconnect();
      this.activeNodes.delete(filter);
    }, RINGTONE_PHRASE_MS + 100);
  }

  private clearUnlockListeners() {
    if (!this.unlockHandler) return;
    window.removeEventListener("pointerdown", this.unlockHandler, true);
    window.removeEventListener("keydown", this.unlockHandler, true);
    this.unlockHandler = null;
  }

  start() {
    if (this.ringing) return;
    this.ringing = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const trigger = () => {
      if (!this.ringing) return;
      if (ctx.state === "running") {
        this.schedulePhrase(ctx);
      } else {
        void ctx
          .resume()
          .then(() => {
            if (this.ringing) this.schedulePhrase(ctx);
          })
          .catch(() => {});
      }
    };

    if (ctx.state !== "running" && typeof window !== "undefined") {
      this.unlockHandler = () => {
        if (!this.ringing) {
          this.clearUnlockListeners();
          return;
        }
        void ctx
          .resume()
          .then(() => {
            this.clearUnlockListeners();
            if (this.ringing) this.schedulePhrase(ctx);
          })
          .catch(() => {});
      };
      window.addEventListener("pointerdown", this.unlockHandler, true);
      window.addEventListener("keydown", this.unlockHandler, true);
    }

    trigger();
    this.loopTimer = setInterval(trigger, RINGTONE_CYCLE_MS);
  }

  stop() {
    if (!this.ringing) return;
    this.ringing = false;
    this.clearUnlockListeners();
    if (this.loopTimer !== null) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    for (const node of this.activeNodes) {
      try {
        if (
          "stop" in node &&
          typeof (node as OscillatorNode).stop === "function"
        ) {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }
    this.activeNodes.clear();
    this.lastPhraseAt = -Infinity;
    // Release the audio device between calls. The next ring opens its own.
    const ctx = this.context;
    this.context = null;
    void ctx?.close().catch(() => {});
  }
}

export const callRingtone = new CallRingtonePlayer();
