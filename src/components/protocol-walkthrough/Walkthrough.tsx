import { documentHref } from "../../lib/nativeShell";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ordinaryOfflineSpend, stories } from "./stories";
import { FlowMap } from "./FlowMap";
import {
  ArrowsRightLeftIcon,
  ChatBubbleLeftRightIcon,
  BuildingStorefrontIcon,
  HandRaisedIcon,
  ShareIcon,
  SignalSlashIcon,
  Squares2X2Icon,
} from "@heroicons/react/24/outline";

const topicIcons: Record<string, typeof ShareIcon> = {
  rooms: ChatBubbleLeftRightIcon,
  ledger: ArrowsRightLeftIcon,
  commitments: ShareIcon,
  consensus: Squares2X2Icon,
  receive: SignalSlashIcon,
  handoff: BuildingStorefrontIcon,
  voting: HandRaisedIcon,
};

const subscribe = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  return () => window.removeEventListener("hashchange", fn);
};
const motionPreference = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (fn: () => void) => {
  const media = window.matchMedia(motionPreference);
  media.addEventListener("change", fn);
  return () => media.removeEventListener("change", fn);
};
function revealChart(chart: HTMLDivElement | null) {
  chart?.focus({ preventScroll: true });
  chart?.scrollIntoView({ block: "start" });
}
function Player({
  story,
  playing,
  setPlaying,
}: {
  story: (typeof stories)[number];
  playing: boolean | null;
  setPlaying: (play: boolean) => void;
}) {
  const reduce = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(motionPreference).matches,
    () => true,
  );
  const [step, setStep] = useState(0);
  const diagram = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const last = story.frames.length - 1;
  const frame = story.frames[step];
  const auto = (playing ?? !reduce) && step < last;
  useEffect(() => {
    if (!diagram.current) return;
    let onScreen = false;
    const refresh = () => setVisible(onScreen && !document.hidden);
    const observer = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.intersectionRatio >= 0.2;
        refresh();
      },
      { threshold: 0.2 },
    );
    observer.observe(diagram.current);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    if (!auto || !visible) return;
    const timer = window.setTimeout(() => setStep(step + 1), 1800);
    return () => window.clearTimeout(timer);
  }, [auto, visible, step]);
  const change = (next: number) => {
    setPlaying(false);
    setPaused(false);
    setStep(next);
  };
  const toggle = () => {
    if (auto) {
      setPlaying(false);
      setPaused(true);
    } else {
      if (step === last) setStep(0);
      setPaused(false);
      setPlaying(true);
    }
  };
  return (
    <>
      <div className='walk-grid' ref={diagram}>
        <figure>
          <figcaption>
            <span>{story.context}</span>
            <button type='button' className='walk-play' onClick={toggle}>
              {auto ? "Pause" : step === last ? "Replay" : "Play"}
            </button>
          </figcaption>
          <FlowMap frame={frame} still={reduce || paused} />
          <div className='walk-track' aria-hidden='true'>
            {story.frames.map((item, index) => (
              <span key={item.title} data-reached={index <= step} />
            ))}
          </div>
        </figure>
        <div
          className='walk-detail'
          aria-live={auto ? "off" : "polite"}
          aria-atomic='true'
        >
          <div>
            <p className='walk-count'>
              Step {step + 1} of {last + 1}
            </p>
            <h3>{frame.title}</h3>
          </div>
          <div>
            <p>{frame.detail}</p>
            <p className='walk-value'>{frame.value}</p>
          </div>
        </div>
      </div>
      <div
        className='walk-controls'
        role='group'
        aria-label='Walkthrough playback'
      >
        <button
          type='button'
          aria-label='Previous step'
          disabled={step === 0}
          onClick={() => change(step - 1)}
        >
          ← Back
        </button>
        <button
          type='button'
          aria-label='Next step'
          disabled={step === last}
          onClick={() => change(step + 1)}
        >
          Next →
        </button>
      </div>
      <div className='walk-sources'>
        {story.sources.map(([label, href]) => (
          <a key={href} href={documentHref(href)}>
            {label}
          </a>
        ))}
      </div>
    </>
  );
}
export function ProtocolWalkthrough() {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
  const selected = stories.find(({ id }) => hash === "#walkthrough-" + id);
  const story = selected ?? stories[0];
  const chart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) revealChart(chart.current);
  }, [selected]);
  const [prepared, setPrepared] = useState(true);
  const [playing, setPlaying] = useState<boolean | null>(null);
  const atCounter = story.id === "handoff";
  return (
    <section
      className='site-paper walk'
      id='walkthrough'
      aria-labelledby='walk-title'
    >
      <header className='walk-heading'>
        <h2 id='walk-title'>Walk through the protocol</h2>
        <p className='walk-intro'>
          Follow the arrows. Pause at any step to read or explore at your own
          pace.
        </p>
      </header>
      <div className='walk-layout'>
        <nav aria-label='Choose a protocol walkthrough' className='walk-topics'>
          {stories.map(({ id, label }) => {
            const Icon = topicIcons[id];
            return (
              <a
                key={id}
                href={"#walkthrough-" + id}
                aria-controls='walk-chart'
                aria-current={story.id === id ? "true" : undefined}
                onClick={(event) => {
                  if (
                    hash === "#walkthrough-" + id &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault();
                    revealChart(chart.current);
                  }
                }}
              >
                <Icon aria-hidden='true' />
                {label}
              </a>
            );
          })}
        </nav>
        <div className='walk-stage'>
          {atCounter && (
            <div
              className='walk-variants'
              role='group'
              aria-label='Compare offline payments'
            >
              <button
                type='button'
                aria-pressed={prepared}
                onClick={() => setPrepared(true)}
              >
                Prepared for the shop
              </button>
              <button
                type='button'
                aria-pressed={!prepared}
                onClick={() => setPrepared(false)}
              >
                Ordinary signed payment
              </button>
            </div>
          )}
          <div
            id='walk-chart'
            ref={chart}
            className='walk-chart'
            role='region'
            aria-label={story.label + " walkthrough"}
            tabIndex={-1}
          >
            <Player
              key={atCounter ? String(prepared) : story.id}
              story={atCounter && !prepared ? ordinaryOfflineSpend : story}
              playing={playing}
              setPlaying={setPlaying}
            />
          </div>
        </div>
      </div>
      <noscript>
        <h3>Walkthrough transcripts</h3>
        {[...stories, ordinaryOfflineSpend].map((s) => (
          <section key={s.context}>
            <h4
              id={
                "walkthrough-" +
                (s === ordinaryOfflineSpend ? "ordinary-offline" : s.id)
              }
            >
              {s.label} · {s.context}
            </h4>
            <ol>
              {s.frames.map((f) => (
                <li key={f.title}>
                  <strong>{f.title}.</strong> {f.detail}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </noscript>
    </section>
  );
}
