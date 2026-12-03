import { useState } from "react";

import { releases } from "../../lib/releases";
import { readRegistryVersion, registryVerdict } from "../../lib/registryCheck";

/** The sentence for a version the registry reported. */
const verdictText = (version: string) => {
  const verdict = registryVerdict(version);
  const lead = `The npm registry's latest p2party is ${version}.`;
  switch (verdict.kind) {
    case "current":
      return `${lead} It is this release.`;
    case "newer":
      return `${lead} It is newer than the release this page describes, so check its release notes before you use it.`;
    case "older-accepted":
      return `${lead} It is older than ${releases.sdk.version} but speaks signaling protocol ${String(verdict.signalingProtocol)}, which the hosted service accepts.`;
    case "refused":
      return verdict.signalingProtocol === null
        ? `${lead} It is older than the first release that speaks signaling protocol ${String(releases.signaling.protocol)}, so the hosted service refuses it. Install the release above instead.`
        : `${lead} It speaks signaling protocol ${String(verdict.signalingProtocol)}, and the hosted service speaks only ${String(releases.signaling.protocol)} and refuses it. Install the release above instead.`;
  }
};

/**
 * The npm warning. The page always says the registry may lag; it names the
 * registry's version only after the visitor asks, because reading it means a
 * request from their browser to a third party, which nothing else on this
 * site makes.
 */
export function RegistryCheck() {
  const [result, setResult] = useState("");
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    setResult("Asking the npm registry…");
    try {
      const version = await readRegistryVersion(AbortSignal.timeout(10_000));
      setResult(verdictText(version));
    } catch {
      setResult(
        "Could not read the npm registry from this page. The release above is the version to install.",
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className='registry-check'>
      <p>
        <strong>Not from the npm registry yet.</strong> The registry version may
        lag behind this release, and an older p2party speaks a signaling
        protocol the hosted service refuses. Install from the release tarball or
        the CDN instead.{" "}
        <a
          href={releases.sdk.release}
          target='_blank'
          rel='noopener noreferrer'
        >
          Release {releases.sdk.version}
        </a>
      </p>
      <p>
        <button
          type='button'
          className='ex-text-button'
          disabled={checking}
          onClick={() => void check()}
        >
          Check what the npm registry has now
        </button>{" "}
        This asks registry.npmjs.org from your browser.
      </p>
      <p role='status' aria-live='polite'>
        {result}
      </p>
    </div>
  );
}
