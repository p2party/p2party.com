import { useCallback, useEffect, useRef, useState } from "react";
import { readSigningIdentityId } from "p2party/contact-verifier";

import p2party from "../protocol/sdk";
import { getIdentityBackupStatus } from "../protocol/identityBackup";
import { removeAppFileCopies } from "../protocol/nativeFiles";
import { purgeFailed, purgeSucceeded } from "../protocol/purgeOutcome";
import {
  forgetJoinedInvitations,
  forgetServerNotices,
} from "../lib/serverNotice";

import type {
  MembershipReceipt,
  PurgeOutcome,
  PurgeTarget,
} from "../protocol/purgeOutcome";

/** The library's two purges, as settlePurge calls them. */
export interface PurgeSteps {
  purgeIdentity: () => Promise<void | MembershipReceipt>;
  purge: () => Promise<void | MembershipReceipt>;
}

/**
 * Run one purge to the end and say what it did.
 *
 * The library deletes what it stores. What this browser agreed to is this
 * app's own localStorage, so no library purge reaches it: a full purge
 * forgets which servers this browser was told about and every invitation it
 * accepted, and an identity purge forgets the invitations, which were
 * accepted as that identity. That step runs whether or not the library's step
 * succeeded, as every step of a purge is attempted before anything is
 * reported.
 *
 * A failure of that step is a local deletion that did not happen, so it is
 * reported, never swallowed. When the library's step failed too, both are
 * reported together under one error carrying `errors` -- which also voids the
 * narrow "only the server's unlink is unconfirmed" report, as it must, since
 * that report promises every local step finished.
 *
 * `uiStorage` is a function because reading `window.localStorage` itself
 * throws where the browser refuses storage to the page.
 *
 * `removeFileCopies` deletes the decrypted copies Android and iOS keep of
 * opened attachments and saved room QR codes. They are not tracked per room,
 * so every purge removes all of them; a later open writes a new copy.
 */
export const settlePurge = async (
  target: PurgeTarget,
  steps: PurgeSteps,
  uiStorage: () => Storage,
  removeFileCopies: () => Promise<void>,
): Promise<PurgeOutcome> => {
  const failures: unknown[] = [];
  let receipt: MembershipReceipt | void;

  try {
    receipt =
      target === "identity" ? await steps.purgeIdentity() : await steps.purge();
  } catch (cause) {
    // A storage error can wrap the SDK settlement as its native Error.cause.
    const settled = cause as {
      membershipResult?: MembershipReceipt;
      cause?: { membershipResult?: MembershipReceipt };
    } | null;
    receipt = settled?.membershipResult ?? settled?.cause?.membershipResult;
    failures.push(cause);
  }

  try {
    if (target === "everything") forgetServerNotices(uiStorage);
    else forgetJoinedInvitations(uiStorage);
  } catch (cause) {
    failures.push(cause);
  }

  try {
    await removeFileCopies();
  } catch (cause) {
    failures.push(cause);
  }

  if (failures.length === 0)
    return purgeSucceeded(target, receipt || undefined);
  return purgeFailed(
    target,
    failures.length === 1
      ? failures[0]
      : Object.assign(new Error("More than one purge step failed."), {
          errors: failures,
        }),
    receipt || undefined,
  );
};

export interface PurgeAction {
  /** This device holds an account to remove. */
  hasAccount: boolean;
  /** The purge currently settling, or null. */
  pending: PurgeTarget | null;
  /** What the last purge did, or null before one has settled. */
  outcome: PurgeOutcome | null;
  run: (target: PurgeTarget) => void;
  retry: () => void;
  dismiss: () => void;
}

/**
 * Run a purge and keep what it did.
 *
 * The menus used to hand the purges straight to onClick. React discards the
 * promise a handler returns, this app installs no unhandledrejection listener
 * and has no error boundary, so a purge that only half settled reported
 * nothing at all -- and it failed silent in the dangerous direction, because
 * the identity reset and the signaling disconnect happen before the durable
 * deletions are awaited.
 */
export const usePurge = (): PurgeAction => {
  const [pending, setPending] = useState<PurgeTarget | null>(null);
  const [outcome, setOutcome] = useState<PurgeOutcome | null>(null);
  const [hasAccount, setHasAccount] = useState(false);
  useEffect(() => {
    // Asked again after each purge settles: removing the account is offered
    // only while there is one.
    if (pending !== null) return;
    let active = true;
    void getIdentityBackupStatus().then(
      (status) => {
        if (active) setHasAccount(!!readSigningIdentityId(status.publicKey));
      },
      () => {
        if (active) setHasAccount(false);
      },
    );
    return () => {
      active = false;
    };
  }, [pending]);
  // Read and written synchronously inside one handler, so it is a ref rather
  // than state: a second click must be refused before the next render.
  const inFlight = useRef(false);

  const run = useCallback((target: PurgeTarget) => {
    // Two terminal teardowns racing would report whichever finished last.
    if (inFlight.current) return;
    inFlight.current = true;
    setOutcome(null);
    setPending(target);

    void (async () => {
      try {
        setOutcome(
          await settlePurge(
            target,
            p2party,
            () => window.localStorage,
            removeAppFileCopies,
          ),
        );
      } catch (cause) {
        // settlePurge reports every step failure itself; this keeps a
        // future bug in it from becoming a discarded rejection.
        setOutcome(purgeFailed(target, cause));
      } finally {
        setPending(null);
        inFlight.current = false;
      }
    })();
  }, []);

  const retry = useCallback(() => {
    if (outcome !== null) run(outcome.target);
  }, [outcome, run]);

  const dismiss = useCallback(() => {
    // Never while a purge is settling: this report is the only thing watching
    // it, and the row that started it is already gone from the menu.
    if (inFlight.current) return;
    setOutcome(null);
  }, []);

  return { hasAccount, pending, outcome, run, retry, dismiss };
};
