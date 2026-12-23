// Only an opted-in browser needs the session library on the saved-room path.
// Load it before pagehide so sealing the final handoff stays synchronous.
export { gcm } from "@noble/ciphers/aes.js";
export { readVaultClaim, ROLLING_VERSION } from "@p2party/rooms";
