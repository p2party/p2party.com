import { useEffect, useState } from "react";

import {
  checkSignaling,
  checkValidator,
  NOT_CHECKED,
  statusSentence,
  type Signaling,
  type Validator,
} from "../../lib/serviceStatus";

/**
 * Whether the public services answer, checked from the visitor's browser when
 * the page opens. Until both answers are in, including in the prerendered
 * page, the line says only what is true without them.
 */
export function ServiceStatus() {
  const [signaling, setSignaling] = useState<Signaling | null>(null);
  const [validator, setValidator] = useState<Validator | null>(null);

  useEffect(() => {
    let current = true;
    void checkSignaling().then((status) => {
      if (current) setSignaling(status);
    });
    void checkValidator().then((status) => {
      if (current) setValidator(status);
    });
    return () => {
      current = false;
    };
  }, []);

  return (
    <div role='status' aria-live='polite' className='service-status'>
      <p>
        <strong>Service status.</strong>{" "}
        {signaling && validator
          ? statusSentence(signaling, validator)
          : NOT_CHECKED}
      </p>
    </div>
  );
}
