import { ENGLISH_WORDLIST } from "@p2party/crypto";

/**
 * Words two people in a room can read out to each other to check that nobody
 * swapped a key between them.
 *
 * They come from the room and the two members' identity keys, in an order both
 * sides share, so each reads the same words about the other. They say nothing
 * about a recording or a call: they only show that both of you hold the same
 * keys for each other.
 *
 * An attacker who can put a key of their own in front of each of you has to
 * find two keys whose words agree. With 88 bits, that takes about 2^44 key
 * pairs, and that is what the count is for.
 */
export const SAY_THE_WORDS = 8;

const bitsPerWord = 11;
const domain = "p2party.com/say-the-words/v1";

export async function sayTheWords(
  roomId: string,
  one: string,
  other: string,
): Promise<string[]> {
  if (ENGLISH_WORDLIST.length !== 1 << bitsPerWord)
    throw Error("The word list has to hold 2048 words.");
  const [first, second] = one < other ? [one, other] : [other, one];
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-512",
      new TextEncoder().encode(JSON.stringify([domain, roomId, first, second])),
    ),
  );
  const words: string[] = [];
  let bits = 0,
    held = 0;
  for (const byte of digest) {
    held = (held << 8) | byte;
    bits += 8;
    if (bits < bitsPerWord) continue;
    bits -= bitsPerWord;
    words.push(ENGLISH_WORDLIST[(held >> bits) & 0x7ff]);
    held &= (1 << bits) - 1;
    if (words.length === SAY_THE_WORDS) break;
  }
  return words;
}
