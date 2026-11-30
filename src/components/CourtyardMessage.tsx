import { useEffect, useRef, useState } from "react";
import { ArrowPathIcon, PauseIcon, PlayIcon } from "@heroicons/react/20/solid";
import {
  useReducedMotion,
  useVisibleIllustration,
} from "../hooks/useIllustration";
import courtyard from "../assets/room-courtyard.webp";
import courtyardSmall from "../assets/room-courtyard-small.webp";
import listener from "../assets/courtyard-listener.webp";

const message = "Meet at dusk.";
// First six ciphertext bytes after the 69-byte header of a synthetic SDK v4 cell.
const ciphertext = "a1 38 7e e8 93 7c";
const captions = [
  "One cat sends a message.",
  "The sender encrypts it before it crosses the wire.",
  "The cat on the roof sees only encrypted bytes.",
  "The recipient decrypts the original words.",
];
const last = captions.length - 1;

export default function CourtyardMessage() {
  const figure = useRef<HTMLElement>(null);
  const visible = useVisibleIllustration(figure);
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [play, setPlay] = useState<boolean | null>(null);
  const frame = reduce && play === null ? last : step;
  const playing = (play ?? !reduce) && frame < last;
  useEffect(() => {
    if (!visible || !playing) return;
    const timer = setTimeout(() => setStep(frame + 1), 2400);
    return () => clearTimeout(timer);
  }, [frame, playing, visible]);
  const toggle = () => {
    if (frame === last) setStep(0);
    setPlay(!playing);
  };
  const Icon = playing ? PauseIcon : frame === last ? ArrowPathIcon : PlayIcon;
  return (
    <figure
      className='home-art courtyard'
      ref={figure}
      data-frame={frame}
      data-moving={visible && playing}
    >
      <div className='courtyard-scene' aria-hidden='true'>
        <img
          className='courtyard-print'
          src={courtyard}
          srcSet={courtyardSmall + " 540w, " + courtyard + " 960w"}
          sizes='(max-width: 44rem) calc(100vw - 2.5rem), (max-width: 75rem) 46vw, 560px'
          width={960}
          height={640}
          fetchPriority='high'
          alt=''
        />
        <img
          className='courtyard-listener'
          src={listener}
          alt=''
          width={220}
          height={206}
        />
        <span className='courtyard-speech courtyard-sender'>{message}</span>
        <span className='courtyard-bytes'>{ciphertext}</span>
        <span className='courtyard-thought'>{ciphertext}</span>
        <span className='courtyard-speech courtyard-recipient'>{message}</span>
      </div>
      <figcaption>
        <span className='sr-only'>
          Two cats send “Meet at dusk.” across the courtyard. A third cat on the
          roof can see the ciphertext but cannot read the message.{" "}
        </span>
        <span aria-live={playing ? "off" : "polite"}>{captions[frame]}</span>
        <button
          type='button'
          className='courtyard-control'
          onClick={toggle}
          aria-label={
            (playing ? "Pause" : frame === last ? "Replay" : "Play") +
            " courtyard animation"
          }
        >
          <Icon aria-hidden='true' />
        </button>
      </figcaption>
    </figure>
  );
}
