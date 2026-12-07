import { isContactPqSuite } from "@p2party/session/contact-verifier";
import { signingAlgorithmEnabled } from "../../lib/inviteProblems";
import {
  signingAlgorithms,
  type SigningAlgorithm,
} from "../../protocol/contactSigning";

const details: Record<SigningAlgorithm, string> = {
  Ed25519: "Small and fast; a large quantum computer could forge it.",
  "ML-DSA-65": "Post-quantum; about 3 KB per signature.",
  "SLH-DSA-SHA2-192s": "Post-quantum and slower; about 16 KB per signature.",
};

export function IdentitySharing({
  suite,
  onChange,
  restoring = false,
  disabled = false,
}: {
  suite: SigningAlgorithm;
  onChange: (value: SigningAlgorithm) => void;
  restoring?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className='space-y-3'>
      <label className='block font-semibold'>
        Signing algorithm
        <select
          className='mt-1 block w-full border-2 border-current bg-white px-3 py-2 dark:bg-zinc-950'
          value={suite}
          disabled={disabled}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "Ed25519" || isContactPqSuite(value)) onChange(value);
          }}
        >
          {signingAlgorithms.map((name) => (
            <option
              key={name}
              disabled={!signingAlgorithmEnabled(name)}
              value={name}
            >
              {name}
              {!signingAlgorithmEnabled(name) && " (retired)"}
            </option>
          ))}
        </select>
      </label>
      <p className='text-sm'>
        {details[suite]}{" "}
        {restoring
          ? "Pick the one you saved with these words; another restores a different account."
          : "Save its name with your recovery words; you need both to restore."}
      </p>
      <p className='border-l-2 border-orange-600 pl-3 text-sm'>
        Your words stay on this device. Servers and members see only public keys
        and signatures.
      </p>
    </div>
  );
}
