import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  savedOperators,
  saveOperators,
  type OperatorService,
} from "../lib/introductionOperators";
import { resolveOperators } from "../lib/verifyIntroductionOperators";
import { checkLookupOrigin } from "../lib/roomLookup";
import type { ServerDescriptor } from "p2party/session";

export default function IntroductionOperatorSettings({
  onChange,
  onLookup,
}: {
  onChange?: (service: OperatorService | undefined) => void;
  onLookup?: (entry: ServerDescriptor) => void;
}) {
  const [selected, setSelected] = useState(savedOperators);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const check = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current) return;
    const form = new FormData(event.currentTarget);
    const read = (i: number) => ({
      name: String(form.get("name" + i)).trim(),
      origin: String(form.get("origin" + i))
        .trim()
        .replace(/\/$/, ""),
    });
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFeedback("");
    try {
      const operators = await resolveOperators(
        [read(0), read(1)],
        controller.signal,
      );
      controller.signal.throwIfAborted();
      const service: OperatorService = { kind: "operators", operators };
      saveOperators(service);
      setSelected(service);
      onChange?.(service);
      setFeedback(
        "Both signed entries match. New private rooms on this device will use these operators.",
      );
    } catch (error) {
      if (!controller.signal.aborted)
        setFeedback(
          error instanceof Error
            ? error.message
            : "Could not check the two operators.",
        );
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  return (
    <details className='blind-custom'>
      <summary>Introduction operators</summary>
      <p>
        Choose who introduces visitors to your private rooms. Checking these
        names sends your IP address to both HTTPS origins. Each must confirm its
        name in a signed directory entry.
      </p>
      <form className='blind-store-form' onSubmit={check}>
        {[0, 1].map((i) => (
          <fieldset key={i} disabled={busy}>
            <legend>
              {i === 0 ? "Inviter’s operator" : "Second operator"}
            </legend>
            <label>
              Operator name
              <input
                required
                name={"name" + i}
                maxLength={128}
                defaultValue={selected?.operators[i].name}
              />
            </label>
            <label>
              Directory origin
              <input
                required
                name={"origin" + i}
                type='url'
                placeholder='https://…'
                maxLength={512}
                defaultValue={selected?.operators[i].origin}
              />
            </label>
          </fieldset>
        ))}
        <button className='ex-button' type='submit' disabled={busy}>
          {busy ? "Checking operators…" : "Check and use both operators"}
        </button>
      </form>
      {selected && (
        <button
          className='vol-secondary'
          type='button'
          disabled={busy}
          onClick={() => {
            saveOperators();
            setSelected(undefined);
            onChange?.(undefined);
            setFeedback(
              "New private rooms will use the default introduction service.",
            );
          }}
        >
          Use the default introduction service
        </button>
      )}
      {onLookup && (
        <form
          className='blind-store-form'
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending.current) return;
            const origin = String(
              new FormData(event.currentTarget).get("lookupOrigin") ?? "",
            )
              .trim()
              .replace(/\/$/u, "");
            const controller = new AbortController();
            pending.current = controller;
            setBusy(true);
            setFeedback("");
            try {
              const entry = await checkLookupOrigin(origin, controller.signal);
              controller.signal.throwIfAborted();
              onLookup(entry);
              setFeedback(
                "Checked " +
                  entry.operator.name +
                  ". Eligible rooms can now use its signed lookup service.",
              );
            } catch (error) {
              if (!controller.signal.aborted)
                setFeedback(
                  error instanceof Error
                    ? error.message
                    : "The lookup operator could not be checked.",
                );
            } finally {
              pending.current = null;
              if (!controller.signal.aborted) setBusy(false);
            }
          }}
        >
          <label>
            Lookup operator’s HTTPS origin
            <input
              required
              name='lookupOrigin'
              type='url'
              maxLength={512}
              placeholder='https://…'
            />
          </label>
          <p>
            Checking sends your address to this origin and saves its signed
            entry for private rooms.
          </p>
          <button className='ex-button' type='submit' disabled={busy}>
            Check lookup operator
          </button>
        </form>
      )}
      {feedback && <p role='status'>{feedback}</p>}
    </details>
  );
}
