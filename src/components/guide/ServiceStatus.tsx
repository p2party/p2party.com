import { useEffect, useState } from "react";

import {
  checkSignaling,
  checkValidator,
  signalingText,
  validatorText,
  type Signaling,
  type Validator,
} from "../../lib/serviceStatus";

/**
 * Whether the public services answer, checked from the visitor's browser when
 * the page opens. A failed check says "not reachable" and nothing more.
 */
export function ServiceStatus() {
  const [signaling, setSignaling] = useState<Signaling>({ state: "checking" });
  const [validator, setValidator] = useState<Validator>({ state: "checking" });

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
        <strong>Right now.</strong>{" "}
        {`Signaling service: ${signalingText(signaling)}. Testnet validator: ${validatorText(validator)}.`}
      </p>
    </div>
  );
}
