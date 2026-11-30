import { useEffect, useRef, useState } from "react";
import { ArrowPathIcon, PauseIcon, PlayIcon } from "@heroicons/react/20/solid";
import {
  useReducedMotion,
  useVisibleIllustration,
} from "../../hooks/useIllustration";
import { FileCard, MessageBubble } from "./MessageBubble";
import { PAYLOAD_BYTES_PER_CELL } from "../../protocol/wire";

const fileSize = 256 * 1024;
const payloadPerChunk = Math.floor(PAYLOAD_BYTES_PER_CELL * 0.9);
const chunks = Math.ceil(fileSize / payloadPerChunk);
const frames = [
  { verified: 0, caption: "The browsers agree on hybrid encryption keys." },
  { verified: 3, caption: "Three chunks match the file’s Merkle root." },
  { verified: 3, caption: "Connection lost. The receiver keeps those chunks." },
  {
    verified: 3,
    caption: "Back online. The receiver requests the two missing chunks.",
  },
  {
    verified: chunks,
    caption: "The final two chunks match. The file is complete.",
  },
];
const last = frames.length - 1;

export default function HeroDemo() {
  const figure = useRef<HTMLElement>(null);
  const visible = useVisibleIllustration(figure);
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  const [play, setPlay] = useState<boolean | null>(null);
  const active = reduced && play === null ? last : step;
  const playing = (play ?? !reduced) && active < last;
  useEffect(() => {
    if (!visible || !playing) return;
    const timer = setTimeout(() => setStep(active + 1), 2400);
    return () => clearTimeout(timer);
  }, [active, playing, visible]);
  const toggle = () => {
    if (active === last) setStep(0);
    setPlay(!playing);
  };
  const Icon = playing ? PauseIcon : active === last ? ArrowPathIcon : PlayIcon;
  const action = playing ? "Pause" : active === last ? "Replay" : "Play";
  const frame = frames[active];
  return (
    <figure
      ref={figure}
      className='room-preview'
      aria-label='Room preview of an interrupted file transfer'
    >
      <figcaption>
        <span>Room preview</span>
        <button
          type='button'
          onClick={toggle}
          aria-label={action + " transfer demo"}
          title={action + " transfer demo"}
        >
          <Icon aria-hidden='true' />
        </button>
      </figcaption>
      <div className='preview-room'>
        <strong>amber lantern</strong>
        <span>{active === 2 ? "Reconnecting…" : "2 people"}</span>
      </div>
      <div className='preview-conversation'>
        <div className='preview-received'>
          <MessageBubble tone='peer' size='sm'>
            Got the field notes?
          </MessageBubble>
        </div>
        <div className='preview-sent'>
          <FileCard
            filename='field-notes.pdf'
            extension='pdf'
            size={fileSize}
            percentage={Math.min(
              100,
              (100 * frame.verified * payloadPerChunk) / fileSize,
            )}
            tone='own'
            compact
          />
        </div>
        <div
          className='preview-received preview-reply'
          style={{ visibility: active === last ? "visible" : "hidden" }}
        >
          <MessageBubble tone='peer' size='sm'>
            Got the whole file. Thanks!
          </MessageBubble>
        </div>
      </div>
      <div className='preview-transfer'>
        <div className='preview-transfer-title'>
          <strong>Verified chunks</strong>
          <span>
            {frame.verified} / {chunks}
          </span>
        </div>
        <div className='preview-chunks' aria-hidden='true'>
          {Array.from({ length: chunks }, (_, index) => (
            <i key={index} data-verified={index < frame.verified} />
          ))}
        </div>
        <p>{frame.caption}</p>
      </div>
    </figure>
  );
}
