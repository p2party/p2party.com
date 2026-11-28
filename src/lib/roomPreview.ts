/**
 * The one line of preview a saved room shows in the rooms list.
 *
 * The SDK reads a message only from rooms loaded in this page; for any other
 * room it answers with a placeholder whose text is "No message" and whose
 * size is zero. The list printed that text as if it were the last message, so
 * a room with three messages read "No message". A room's last message is now
 * its text, shortened, or "File: <name>" for a file, or nothing when it
 * cannot be read here; never a placeholder that reads like a message.
 */

const PREVIEW_CHARACTERS = 80;

export interface LastMessageRead {
  readonly message: string | Blob;
  readonly size: number;
  readonly filename: string;
  readonly category: string;
}

/** One line, at most PREVIEW_CHARACTERS, cut on a character boundary. */
const shorten = (text: string): string => {
  const line = text.replace(/\s+/gu, " ").trim();
  const characters = [...line];
  return characters.length <= PREVIEW_CHARACTERS
    ? line
    : `${characters.slice(0, PREVIEW_CHARACTERS - 1).join("")}…`;
};

/** Whether the SDK actually found the message, rather than its placeholder. */
export const isReadableMessage = (read: LastMessageRead): boolean =>
  read.size > 0 || read.filename.length > 0;

export const roomPreview = ({
  messageCount,
  last,
  textCategory,
  fileName,
}: {
  messageCount: number;
  /** What readMessage answered for the room's last message, if it was asked. */
  last: LastMessageRead | undefined;
  /** The SDK's category for text messages. */
  textCategory: string;
  /** How a peer-supplied file name is made safe to show. */
  fileName: (name: string) => string;
}): string => {
  if (messageCount === 0) return "No messages yet";
  if (!last || !isReadableMessage(last)) return "";
  if (last.category === textCategory)
    return typeof last.message === "string" ? shorten(last.message) : "";
  return `File: ${fileName(last.filename)}`;
};
