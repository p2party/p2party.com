/**
 * What p2party.com gives the SDK's room (`@p2party/rooms`).
 *
 * The room protocol is the SDK's. Its cryptography module comes from this
 * site's self-hosted, integrity-pinned copy; post-quantum member keys use the
 * ledger client's native signer; the algorithm policy is this release's
 * reviewed one; and introductions book this build's hosted service. Each
 * entry point imports this module first: the site (main.tsx), its server
 * render, the saved offline room and the tests' preload.
 *
 * The services load on first use (roomServices.ts), so the landing page
 * carries only the data below.
 */
import { configureRoom } from "@p2party/rooms";
import { room as cryptoPolicy } from "../content/crypto-policy.json";
import { compact } from "../../vendor/blind-rendezvous/profiles.json";
import { hostedPilot, INVITE_ORIGIN } from "./siteServers";

const services = () => import("./roomServices");

configureRoom({
  loadWasmBinary: () => services().then((s) => s.loadWasmBinary()),
  contactSignatureProvider: () =>
    services().then((s) => s.contactSignatureProvider()),
  cryptoPolicy,
  signingPreference: () => services().then((s) => s.signingPreference()),
  publicOrigin: INVITE_ORIGIN,
  pilot: hostedPilot,
  blindRendezvous: {
    profiles: { compact },
    load: () => services().then((s) => s.loadBlindRendezvous()),
  },
});
