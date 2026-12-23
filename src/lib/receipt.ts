import { introductionNames, lookupName } from "./siteServers";

import type {
  IntroductionLookup,
  LookupHint,
  PrivateOptions,
} from "@p2party/rooms";

/**
 * What each server a room uses can see, for the room's menu.
 *
 * Each line is the most the protocol lets that party see (p2party-js
 * docs/one-room.md, section 9). A line appears only for a party this room's
 * own settings and state say it uses, so nothing here claims a server was
 * reached that was not, and nothing claims a server kept what it saw: these
 * are limits on what it could see, not a log of what it did.
 */
export interface Sighting {
  /** Stable, for lists and tests. */
  id: "site" | "introduction" | "signaling" | "lookup" | "relay" | "members";
  /** Who, by names a person can check: hosts, or a role. */
  who: string[];
  /** What they can see. */
  sees: string;
}

export interface ReceiptInput {
  /** The host this page was served from. */
  site: string;
  config: PrivateOptions;
  /** The room runs on codes passed by hand, with no servers at all. */
  offline: boolean;
  offlineTexts?: boolean;
  /** Words and a PIN are on, or this visit came in by them. */
  words: boolean;
  /** The address lookup this room may ask for this device's public address. */
  lookup?: LookupHint | IntroductionLookup;
  /** The origin of the operator relay carrying this device's link now. */
  relay?: string;
  /** Only the person who invited this one is linked to directly. */
  inviterOnly: boolean;
  /** Members linked to this device. */
  others: number;
  /** The signaling hosts words and a PIN go through. */
  signaling: readonly string[];
}

const hostOf = (origin: string) =>
  URL.canParse(origin) ? new URL(origin).host : origin;

export function receipt({
  site,
  config,
  offline,
  offlineTexts,
  words,
  lookup,
  relay,
  inviterOnly,
  others,
  signaling,
}: ReceiptInput): Sighting[] {
  const lines: Sighting[] = [
    {
      id: "site",
      who: [site],
      sees: "Your IP and the page you requested. When loading the page, the part after # stays in your browser.",
    },
  ];
  if (!offline && (config.discovery === "blind" || config.recovery === "blind"))
    lines.push({
      id: "introduction",
      who: introductionNames(config.service),
      sees: offlineTexts
        ? "Your IP, pairing, timing, unpadded encrypted record sizes and public feed requests. Each reachable host deletes its copy immediately after verified pickup. It can link the requesting IP to the deleted copy and infer who talks to whom. Other copies expire within 24 hours."
        : "Your IP address, the time, and that you and the other side were paired. They cannot read the messages.",
    });
  if (!offline && words)
    lines.push({
      id: "signaling",
      who: signaling.length ? [...signaling] : ["The signaling service"],
      sees: "Your IP address and when you are online, and the IP address and time of anyone who joins with the words. The service cannot read the messages.",
    });
  if (lookup)
    lines.push({
      id: "lookup",
      who: [lookupName(lookup)],
      sees: "Your public IP address and the time, if your browser asks it.",
    });
  if (relay)
    lines.push({
      id: "relay",
      who: [hostOf(relay)],
      sees: "Both ends’ addresses, and when and how much you send. Never what.",
    });
  if (others > 0)
    lines.push({
      id: "members",
      who: [inviterOnly ? "Your inviter" : "Members you are linked to"],
      sees: inviterOnly
        ? "Your IP address and your messages. Other members see your messages, not your IP address."
        : "Your IP address and your messages.",
    });
  return lines;
}
