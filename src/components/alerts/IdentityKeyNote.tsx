/**
 * Why a person in the room has the name they have, in the only terms the
 * client can know.
 *
 * A contact is saved under its identity key, and the key is the only handle
 * the client has on "the same person": it looks a sender up by the key the
 * sender presents. So it cannot tell that someone's key changed. A new key,
 * whoever holds it, simply finds no saved contact and is shown as unknown.
 * What it can say truthfully is which of the two this is.
 */
const savedKeyNote = (name: string) =>
  `This person is shown as ${name} because they present the key you saved under that name.`;

export const UNSAVED_KEY_NOTE =
  "This person is shown as unknown because they present a key you have not saved.";

export const IdentityKeyNote = ({
  savedName,
  className = "",
}: {
  /** The name this key was saved under, if it was saved. */
  savedName?: string;
  className?: string;
}) => (
  <p className={`text-sm text-zinc-600 dark:text-zinc-300 ${className}`}>
    {savedName ? savedKeyNote(savedName) : UNSAVED_KEY_NOTE}
  </p>
);
