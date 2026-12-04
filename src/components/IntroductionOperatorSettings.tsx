import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  savedOperators,
  saveOperators,
  type OperatorService,
} from "../lib/introductionOperators";
import { resolveOperators } from "../lib/verifyIntroductionOperators";

/** Settings → Advanced: who introduces visitors to the rooms you create. */
export default function IntroductionOperatorSettings() {
  const id = useId();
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
      setFeedback("Both entries match. New rooms will use these operators.");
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
    <section className='operator-settings' aria-labelledby={id}>
      <h3 id={id}>Introduction operators</h3>
      <p>
        Who introduces visitors to rooms you create; checking sends your IP to
        both.
      </p>
      <form className='blind-store-form' onSubmit={check}>
        {[0, 1].map((i) => (
          <fieldset key={i} disabled={busy}>
            <legend>{i === 0 ? "First operator" : "Second operator"}</legend>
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
            setFeedback("New rooms will use p2party’s introduction servers.");
          }}
        >
          Use p2party’s introduction servers
        </button>
      )}
      {feedback && <p role='status'>{feedback}</p>}
    </section>
  );
}
