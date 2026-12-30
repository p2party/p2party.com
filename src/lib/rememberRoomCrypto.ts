// Only an opted-in browser needs the session library on the saved-room path.
// Load it before pagehide so sealing the final handoff stays synchronous.
export { gcm } from "@noble/ciphers/aes.js";
export {
  GroupReload,
  readVaultClaim,
  ROLLING_VERSION,
  wipeGroupIdentity,
} from "@p2party/rooms";
