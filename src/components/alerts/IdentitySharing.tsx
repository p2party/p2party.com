import { isContactPqSuite } from "p2party/contact-verifier";
import { signingAlgorithmEnabled } from "../../lib/inviteProblems";
import {
  signingAlgorithms,
  type SigningAlgorithm,
} from "../../protocol/contactSigning";

const details: Record<SigningAlgorithm, string> = {
  Ed25519:
    "Compact and fast. A sufficiently powerful quantum computer could forge this signature.",
  "ML-DSA-65":
    "A lattice-based post-quantum signature. Each signature uses about 3 KB.",
  "SLH-DSA-SHA2-192s":
    "A hash-based post-quantum signature. Signing takes longer and each signature uses about 16 KB.",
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
          ? "Choose the algorithm you used when you saved these words. A different choice restores a different account."
          : "Save the algorithm name with your recovery words. You need both to restore the same account."}
      </p>
      <dl className='space-y-2 border-l-2 border-orange-600 pl-3 text-sm'>
        <div>
          <dt className='font-semibold'>On this device</dt>
          <dd>
            Your browser derives your signing key from your words, algorithm and
            optional password. These stay on your device.
          </dd>
        </div>
        <div>
          <dt className='font-semibold'>Named-room server and peers</dt>
          <dd>
            Your browser signs a fresh challenge. The server and peers check the
            signature against your public signing key to recognize you.
          </dd>
        </div>
        <div>
          <dt className='font-semibold'>Peer-hosted group members</dt>
          <dd>
            Your browser creates a fresh signing key for each group with this
            algorithm. Members check its signatures when they admit peers and
            agree on a new host.
          </dd>
        </div>
      </dl>
    </div>
  );
}
