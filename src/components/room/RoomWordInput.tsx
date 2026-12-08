import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ClipboardEventHandler, RefObject } from "react";
import { roomWordCompletion } from "../../lib/roomWordCompletion";

interface Props {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  kind: "name" | "pin";
  acceptsLink?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onPaste?: ClipboardEventHandler<HTMLInputElement>;
  placeholder?: string;
  required?: boolean;
  name?: string;
  disabled?: boolean;
}

export default function RoomWordInput({
  id,
  value,
  onValueChange,
  kind,
  acceptsLink,
  inputRef,
  ...props
}: Props) {
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localInput;
  const list = useId();
  const [caret, setCaret] = useState<[number, number] | null>(null);
  const [active, setActive] = useState(-1);
  const composing = useRef(false);
  const restoreCaret = useRef<number | null>(null);
  const maxWords = kind === "name" ? 2 : 5;
  const offer =
    value.length <= 160 &&
    caret &&
    roomWordCompletion(value, caret[0], caret[1], maxWords);

  function track(element: HTMLInputElement) {
    if (composing.current || element !== document.activeElement) return;
    setCaret([element.selectionStart ?? 0, element.selectionEnd ?? 0]);
    setActive(-1);
  }
  function choose(word: string) {
    if (!offer) return;
    const insert = word + (offer.appendSpace ? " " : "");
    const next = value.slice(0, offer.start) + insert + value.slice(offer.end);
    restoreCaret.current = offer.start + insert.length;
    onValueChange(next);
    setCaret(null);
    setActive(-1);
  }
  useLayoutEffect(() => {
    if (restoreCaret.current === null) return;
    const position = restoreCaret.current;
    restoreCaret.current = null;
    input.current?.focus({ preventScroll: true });
    input.current?.setSelectionRange(position, position);
  }, [value, input]);

  return (
    <div className='room-word-control'>
      <input
        {...props}
        id={id}
        ref={input}
        value={value}
        type={kind === "pin" ? "password" : "text"}
        role={kind === "name" ? "combobox" : undefined}
        aria-autocomplete={kind === "name" ? "list" : undefined}
        aria-expanded={kind === "name" ? !!offer : undefined}
        aria-controls={offer ? list : undefined}
        aria-activedescendant={
          offer && active >= 0 ? list + "-" + active : undefined
        }
        autoComplete='off'
        autoCorrect='off'
        autoCapitalize='none'
        spellCheck={false}
        maxLength={acceptsLink ? undefined : kind === "pin" ? 150 : 160}
        onFocus={(event) => track(event.currentTarget)}
        onClick={(event) => track(event.currentTarget)}
        onSelect={(event) => {
          const field = event.currentTarget;
          if (
            caret &&
            (field.selectionStart !== caret[0] ||
              field.selectionEnd !== caret[1])
          )
            track(field);
        }}
        onBlur={() => setCaret(null)}
        onCompositionStart={() => {
          composing.current = true;
          setCaret(null);
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          track(event.currentTarget);
        }}
        onChange={(event) => {
          onValueChange(event.target.value);
          track(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (!offer || event.nativeEvent.isComposing) return;
          const count = offer.matches.length;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const forward = event.key === "ArrowDown";
            setActive((index) =>
              forward
                ? (index + 1) % count
                : index <= 0
                  ? count - 1
                  : index - 1,
            );
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            choose(offer.matches[active]!);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setCaret(null);
          }
        }}
      />
      {offer && (
        <div
          role='listbox'
          id={list}
          aria-label='Word suggestions'
          className='room-word-options'
        >
          {offer.matches.map((word, i) => (
            <button
              key={word}
              id={list + "-" + i}
              type='button'
              role='option'
              aria-selected={active === i}
              tabIndex={-1}
              // iOS Safari sends a compatibility mousedown after touch release.
              // Keep the text field focused until the button receives its click.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(word)}
            >
              {word}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
