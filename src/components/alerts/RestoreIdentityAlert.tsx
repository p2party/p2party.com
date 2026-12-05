import { useCallback, useEffect, useMemo, useState } from "react";

import { ChevronDownIcon } from "@heroicons/react/16/solid";

import {
  Alert,
  AlertActions,
  AlertBody,
  AlertDescription,
  AlertTitle,
} from "../alert";
import { Button } from "../button";
import { Description, ErrorMessage, Field, Label } from "../fieldset";
import { Input } from "../input";
import { Text } from "../text";
import { Textarea } from "../textarea";

import {
  defaultSigningAlgorithm,
  shortSigningIdentity,
  readRecoveryDetails,
  type SigningAlgorithm,
} from "../../protocol/contactSigning";
import { IdentitySharing } from "./IdentitySharing";
import {
  getIdentityBackupStatus,
  INVALID_RECOVERY_PHRASE_MESSAGE,
  isInvalidRecoveryPhraseError,
  restoreIdentityFromMnemonic,
  validateMnemonicWords,
} from "../../protocol/identityBackup";

import type {
  MnemonicValidation,
  RestoredIdentity,
} from "../../protocol/identityBackup";
import type { Dispatch, SetStateAction } from "react";

export interface RestoreIdentityAlertProps {
  isOpen: boolean;
  /**
   * Closing through the dialog's own buttons drops the typed phrase from
   * memory on the way out. A parent that flips this to `false` behind the
   * dialog's back — a "close everything" path, a route change — does not, so
   * include the open state in this dialog's React key. Remounting
   * guarantees the recovery phrase and the password never outlive the panel
   * they were typed into, whoever closed it. The cost is the 100ms leave
   * transition, which the remount skips.
   */
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}

/**
 * How many words the user has typed, for the counter beside the input.
 *
 * Display only. The canonical form of a phrase — NFKD, whitespace collapsed,
 * trimmed, lowercased — is the library's to define, and it applies it to both
 * the check and the derivation, so a second normaliser here could only drift
 * away from the one that decides which identity a phrase produces.
 */
const countWords = (phrase: string): number =>
  phrase
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;

/**
 * Adopt an identity from the recovery phrase that produced it.
 *
 * The phrase is checked as it is typed — length, and every word's membership of
 * the wordlist — so a transcription mistake is named with its position before
 * anything is touched. The checksum is not checked here: it is a SHA-512 over
 * the phrase and only reachable asynchronously, so the library verifies it
 * inside the restore, and its verdict lands in the same place beside the input.
 * Either way an invalid phrase costs nothing: the library rejects it before it
 * disconnects anything.
 *
 * A restore is a replacement, not a merge. Whatever identity this device holds
 * is gone afterwards, and only a phrase brings one back — so an identity that
 * was generated at random cannot be recovered once this succeeds. The warning
 * says so, and it says so before the button, not after it.
 *
 * The phrase is held for exactly as long as it is on screen. Neither this app
 * nor the SDK writes it anywhere; closing clears it, and remounting on every
 * open and close is what makes that true for the ways out that are not this
 * dialog's own buttons.
 */
const RestoreIdentityAlert = ({
  isOpen,
  setIsOpen,
}: RestoreIdentityAlertProps) => {
  const [phrase, setPhrase] = useState("");
  const [currentKey, setCurrentKey] = useState("");
  const [signingSuite, setSigningSuite] = useState<SigningAlgorithm>(
    defaultSigningAlgorithm,
  );
  const [password, setPassword] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [rejectedReason, setRejectedReason] = useState("");
  const [restored, setRestored] = useState<RestoredIdentity | null>(null);
  const [error, setError] = useState("");
  const [isWorking, setIsWorking] = useState(false);

  const wordCount = countWords(phrase);

  /**
   * The structural check, on every keystroke.
   *
   * It is cheap — no hashing — but it can throw: the adapter resolves the SDK
   * call at call time and names the missing function when a build without the
   * identity backup API is vendored. A render must not throw for that, so the
   * failure becomes the field's message like any other reason the phrase is
   * unusable.
   */
  const validation = useMemo<MnemonicValidation | null>(() => {
    if (countWords(phrase) === 0) return null;

    try {
      return validateMnemonicWords(phrase);
    } catch (cause) {
      return {
        ok: false,
        reason:
          cause instanceof Error
            ? cause.message
            : "The recovery phrase could not be checked.",
      };
    }
  }, [phrase]);

  // The key this device holds now, beside the one a phrase would bring.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getIdentityBackupStatus().then(
      (status) => {
        if (!cancelled) setCurrentKey(status.publicKey);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  /**
   * What to say beside the input, and nowhere else.
   *
   * A rejected restore wins over the live check, because it is the later and
   * more complete verdict — the checksum, which the live check cannot see. Both
   * quote a word of the user's phrase and its position, which makes them secret
   * material: they belong in this field and never in a log line, a toast or a
   * report.
   */
  const phraseProblem =
    rejectedReason.length > 0
      ? rejectedReason
      : validation !== null && !validation.ok
        ? (validation.reason ?? INVALID_RECOVERY_PHRASE_MESSAGE)
        : "";

  const phraseLooksValid =
    validation?.ok === true && rejectedReason.length === 0;

  /**
   * Closing drops the phrase and the password along with everything else, which
   * is the point: they are held only for as long as they are on screen.
   */
  const close = useCallback(() => {
    setIsOpen(false);
    setPhrase("");
    setPassword("");
    setAdvancedOpen(false);
    setRejectedReason("");
    setRestored(null);
    setError("");
    setIsWorking(false);
  }, [setIsOpen]);

  const handlePhraseChange = (value: string) => {
    const details = readRecoveryDetails(value);
    if (details.suite) setSigningSuite(details.suite);
    setPhrase(details.words);
    // The rejection described the phrase that was submitted, not this one.
    setRejectedReason("");
    setError("");
  };

  const handleRestore = async () => {
    setError("");
    setRejectedReason("");
    setIsWorking(true);
    try {
      const identity = await restoreIdentityFromMnemonic(
        phrase,
        password.length > 0 ? password : undefined,
        signingSuite,
      );
      setRestored(identity);
    } catch (cause) {
      // A bad phrase keeps the user in the form with the reason under the
      // input; anything else is a storage or transport failure, and saying so
      // in the form would blame the words they typed.
      if (isInvalidRecoveryPhraseError(cause))
        setRejectedReason(
          cause instanceof Error
            ? cause.message
            : INVALID_RECOVERY_PHRASE_MESSAGE,
        );
      else
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not restore the account.",
        );
    } finally {
      setIsWorking(false);
    }
  };

  const shownPublicKey = restored?.publicKey ?? currentKey;

  return (
    <Alert
      open={isOpen}
      // Closable from the keyboard and the backdrop, except while a restore is
      // in flight: abandoning it half-way would leave the swap to finish under
      // a dialog that is no longer watching it.
      onClose={() => {
        if (!isWorking) close();
      }}
      size='xl'
    >
      <AlertTitle>Restore account</AlertTitle>
      <AlertDescription>
        Use the recovery details you saved when you created your account.
      </AlertDescription>

      <AlertBody className='space-y-4'>
        <div className='border-2 border-zinc-950 p-3 dark:border-zinc-200'>
          <p className='font-mono text-xs tracking-[0.12em] text-zinc-500 uppercase dark:text-zinc-400'>
            {restored !== null
              ? "Restored public signing key"
              : "Current public signing key"}
          </p>
          <p className='mt-1 font-mono text-sm break-all text-zinc-950 dark:text-white'>
            {shownPublicKey.length > 0
              ? shortSigningIdentity(shownPublicKey)
              : "None on this device yet"}
          </p>
        </div>

        {restored === null && (
          <>
            {shownPublicKey.length > 0 && (
              <div className='border-2 border-orange-500 bg-orange-50/70 p-3 text-sm text-zinc-950 dark:bg-orange-950/25 dark:text-zinc-100'>
                <p className='font-semibold'>
                  Restoring replaces the account on this device.
                </p>
                <p className='mt-1'>
                  You’ll need the current account’s recovery details to switch
                  back. Contacts who saved its signing key will need to verify
                  any new key. Your rooms, messages and address book stay on
                  this device.
                </p>
              </div>
            )}

            <IdentitySharing
              suite={signingSuite}
              onChange={setSigningSuite}
              disabled={isWorking}
              restoring
            />
            <Field>
              <Label>Recovery phrase</Label>
              <Description>
                Paste your copied recovery details to fill in the algorithm, or
                enter your 12 to 48 words in order and select the algorithm
                yourself.
              </Description>
              <Textarea
                autoFocus
                name='restore-identity-phrase'
                rows={4}
                resizable={false}
                spellCheck={false}
                autoCapitalize='none'
                autoCorrect='off'
                autoComplete='off'
                invalid={phraseProblem.length > 0}
                value={phrase}
                onChange={(event) => {
                  handlePhraseChange(event.target.value);
                }}
              />
              {/* One live region, mounted whether or not it has anything to
                  say: a region that appears along with its first message is
                  not announced by a screen reader, only its later changes
                  are. Its content is registered with the field either way, so
                  the textarea's aria-describedby follows the message. */}
              <div aria-live='polite' className='mt-3'>
                {phraseProblem.length > 0 && (
                  <ErrorMessage>{phraseProblem}</ErrorMessage>
                )}
                {phraseProblem.length === 0 && phraseLooksValid && (
                  <Description>
                    {wordCount} words, all in the wordlist. The phrase&apos;s
                    own checksum is verified when you restore.
                  </Description>
                )}
              </div>
            </Field>

            <div className='border-2 border-zinc-950 dark:border-zinc-200'>
              <button
                type='button'
                aria-expanded={advancedOpen}
                aria-controls='restore-identity-advanced'
                onClick={() => setAdvancedOpen(!advancedOpen)}
                className='flex w-full items-center justify-between px-3 py-2 font-mono text-xs font-bold tracking-[0.12em] text-zinc-950 uppercase dark:text-white'
              >
                Advanced
                <ChevronDownIcon
                  className={
                    advancedOpen ? "size-4 rotate-180" : "size-4 rotate-0"
                  }
                />
              </button>
              <div
                id='restore-identity-advanced'
                hidden={!advancedOpen}
                className='border-t-2 border-zinc-950 p-3 dark:border-zinc-200'
              >
                <Field>
                  <Label htmlFor='restore-identity-password'>
                    Recovery password (optional)
                  </Label>
                  <Description>
                    Enter it if you set one when creating this account.
                  </Description>
                  <Input
                    id='restore-identity-password'
                    name='restore-identity-password'
                    type='password'
                    autoComplete='off'
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setError("");
                    }}
                  />
                </Field>
                <p className='mt-3 text-sm text-orange-800 dark:text-orange-300'>
                  Use the exact original password. A different password opens a
                  different account.
                </p>
              </div>
            </div>

            {error.length > 0 && (
              <p
                role='alert'
                className='border-2 border-red-500 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300'
              >
                {error}
              </p>
            )}
          </>
        )}

        {restored !== null && (
          <>
            <Text>
              Your account is ready on this device. Your rooms, messages and
              address book are as they were.
            </Text>
            <Text>
              Contacts who saved this signing key will recognize you. Others
              will see you as someone they have not saved.
            </Text>

            {error.length > 0 && (
              <p
                role='alert'
                className='border-2 border-red-500 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300'
              >
                {error}
              </p>
            )}
          </>
        )}
      </AlertBody>

      <AlertActions>
        {restored === null && (
          <>
            <Button plain disabled={isWorking} onClick={close}>
              Cancel
            </Button>
            <Button
              color='orange'
              disabled={!phraseLooksValid || isWorking}
              onClick={handleRestore}
            >
              {isWorking ? "Restoring…" : "Restore account"}
            </Button>
          </>
        )}

        {restored !== null && (
          <Button autoFocus onClick={close}>
            Done
          </Button>
        )}
      </AlertActions>
    </Alert>
  );
};

export default RestoreIdentityAlert;
