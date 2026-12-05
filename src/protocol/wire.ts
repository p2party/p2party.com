/**
 * The payload a wire cell carries, as a literal, for the landing page's demo.
 *
 * It belongs to the SDK, but importing the SDK for one integer would put its
 * WebRTC and cryptography code on the landing page. It cannot change without
 * a protocol version change, and tests/wire.test.ts checks it against the SDK.
 */
export const PAYLOAD_BYTES_PER_CELL = 61_912;
