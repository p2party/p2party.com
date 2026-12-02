import { VOLUNTEER_OFFER_PREFIX as offerPrefix } from "./openVolunteerSettings";
export { isVolunteerInviteFragment } from "./openVolunteerSettings";
import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
import {
  decodePrivateFields as decode,
  encodePrivateFields as encode,
} from "./privateInviteFields";
import {
  fingerprint,
  hex,
  limitBytes,
  validateContact,
  type VolunteerContact,
  type VolunteerDescription,
  type VolunteerRole,
} from "./volunteerChannels";
import {
  VOLUNTEER_DEFAULT_BYTES,
  VOLUNTEER_INTRO_MS,
  VOLUNTEER_MAX_SDP,
} from "./volunteerLimits";

export {
  VOLUNTEER_DEFAULT_BYTES,
  VOLUNTEER_INTRO_MS,
  VOLUNTEER_MAX_BYTES,
} from "./volunteerLimits";
export type {
  VolunteerContact,
  VolunteerDescription,
  VolunteerRole,
} from "./volunteerChannels";

export const VOLUNTEER_READER_PATH = "/downloads/volunteer-invitation.html";
const linkPrefix = PUBLIC_ORIGIN + "/#";

const answerPrefix = "p2party-volunteer-answer-v2.";
const contactPrefix = "p2party-volunteer-contact-v2.";

// JSON can escape each ASCII SDP character into two bytes, before base64.
const descriptionLimit = 4 * Math.ceil((2 * VOLUNTEER_MAX_SDP + 256) / 3);
export const VOLUNTEER_INVITE_INPUT_LIMIT =
  linkPrefix.length + offerPrefix.length + descriptionLimit + 16;
const jobPattern = /^[0-9a-f]{32}$/u;
const dateLimit = 8_640_000_000_000_000;

export type VolunteerJob = {
  jobId: string;
  issuedAt: number;
  expiresAt: number;
  maxBytes: number;
};
type Card<Kind extends "offer" | "answer"> = VolunteerJob & {
  kind: Kind;
  role: VolunteerRole;
  description: { type: Kind; sdp: string };
};
export type VolunteerOffer = Card<"offer">;
export type VolunteerInvite = VolunteerOffer;
export type VolunteerAnswer = Card<"answer">;

function isRole(value: unknown): value is VolunteerRole {
  return value === "initiator" || value === "responder";
}

function isDate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= dateLimit
  );
}

function checkJob(job: VolunteerJob): void {
  if (
    typeof job.jobId !== "string" ||
    !jobPattern.test(job.jobId) ||
    !isDate(job.issuedAt) ||
    !isDate(job.expiresAt) ||
    job.expiresAt <= job.issuedAt ||
    job.expiresAt - job.issuedAt > VOLUNTEER_INTRO_MS ||
    typeof job.maxBytes !== "number"
  )
    throw Error("The volunteer invitation has invalid limits or dates.");
  limitBytes(job.maxBytes);
}

export function makeVolunteerJob(
  maxBytes = VOLUNTEER_DEFAULT_BYTES,
  now = Date.now(),
): VolunteerJob {
  const jobId = hex(crypto.getRandomValues(new Uint8Array(16)));
  const job = {
    jobId,
    issuedAt: now,
    expiresAt: now + VOLUNTEER_INTRO_MS,
    maxBytes,
  };
  checkJob(job);
  return job;
}

function card<Kind extends "offer" | "answer">(
  kind: Kind,
  job: VolunteerJob,
  role: VolunteerRole,
  description: VolunteerDescription,
): Card<Kind> {
  checkJob(job);
  fingerprint(description, kind);
  if (!isRole(role) || !/^[\t\n\r\x20-\x7e]+$/u.test(description.sdp))
    throw Error("This invitation has an invalid connection description.");
  const { jobId, issuedAt, expiresAt, maxBytes } = job;
  return {
    kind,
    jobId,
    issuedAt,
    expiresAt,
    maxBytes,
    role,
    description: { type: kind, sdp: description.sdp },
  };
}

export function makeVolunteerOffer(
  job: VolunteerJob,
  role: VolunteerRole,
  description: VolunteerDescription,
): VolunteerOffer {
  return card("offer", job, role, description);
}

export function volunteerInviteStatus(
  invite: Pick<VolunteerJob, "issuedAt" | "expiresAt">,
  now = Date.now(),
): "upcoming" | "available" | "expired" {
  if (now < invite.issuedAt) return "upcoming";
  return now < invite.expiresAt ? "available" : "expired";
}

function checkCurrent(offer: VolunteerOffer, now: number): void {
  switch (volunteerInviteStatus(offer, now)) {
    case "expired":
      throw Error(
        "This invitation has expired. Ask the volunteer for a new one.",
      );
    case "upcoming":
      throw Error(
        "This invitation is dated in the future. Check the time on your device.",
      );
  }
}

export function makeVolunteerAnswer(
  offer: VolunteerOffer,
  description: VolunteerDescription,
  now = Date.now(),
): VolunteerAnswer {
  checkCurrent(offer, now);
  return card("answer", offer, offer.role, description);
}

function cardText<Kind extends "offer" | "answer">(
  value: Card<Kind>,
  prefix: string,
): string {
  const checked = card(value.kind, value, value.role, value.description);
  return encode(prefix, [
    checked.jobId,
    checked.role,
    checked.issuedAt,
    checked.expiresAt,
    checked.maxBytes,
    checked.description.sdp,
  ]);
}

function readCard<Kind extends "offer" | "answer">(
  kind: Kind,
  input: string,
  prefix: string,
): Card<Kind> {
  const fields = decode(input, prefix, descriptionLimit);
  const [jobId, role, issuedAt, expiresAt, maxBytes, sdp] = fields;
  if (
    fields.length !== 6 ||
    typeof jobId !== "string" ||
    !isRole(role) ||
    typeof issuedAt !== "number" ||
    typeof expiresAt !== "number" ||
    typeof maxBytes !== "number" ||
    typeof sdp !== "string"
  )
    throw Error(
      "This code does not contain a complete connection description.",
    );
  return card(kind, { jobId, issuedAt, expiresAt, maxBytes }, role, {
    type: kind,
    sdp,
  });
}

export const volunteerInviteText = (offer: VolunteerOffer): string =>
  cardText(offer, offerPrefix);

export const volunteerInviteLink = (offer: VolunteerOffer): string =>
  linkPrefix + volunteerInviteText(offer);

export function readVolunteerInvite(input: string): VolunteerOffer {
  if (input.length > VOLUNTEER_INVITE_INPUT_LIMIT)
    throw Error("This invitation is too long.");
  let code = input.trim();
  if (code.startsWith(linkPrefix)) code = code.slice(linkPrefix.length);
  else if (code.startsWith("#")) code = code.slice(1);
  return readCard("offer", code, offerPrefix);
}

export const volunteerAnswerText = (answer: VolunteerAnswer): string =>
  cardText(answer, answerPrefix);

export function readVolunteerAnswer(
  input: string,
  offer: VolunteerOffer,
  now = Date.now(),
): VolunteerAnswer {
  if (input.length > VOLUNTEER_INVITE_INPUT_LIMIT)
    throw Error("This reply is too long.");
  checkCurrent(offer, now);
  const reply = readCard("answer", input.trim(), answerPrefix);
  if (
    reply.jobId !== offer.jobId ||
    reply.role !== offer.role ||
    reply.issuedAt !== offer.issuedAt ||
    reply.expiresAt !== offer.expiresAt ||
    reply.maxBytes !== offer.maxBytes
  )
    throw Error("This reply belongs to a different volunteer invitation.");
  return reply;
}

export function volunteerContactText(
  jobId: string,
  contact: VolunteerContact,
): string {
  if (!jobPattern.test(jobId))
    throw Error("Invalid volunteer invitation identifier.");
  if (!isRole(contact.role)) throw Error("Invalid volunteer participant.");
  validateContact(contact, contact.role);
  return encode(contactPrefix, [
    jobId,
    contact.role,
    contact.identity,
    contact.fingerprint,
  ]);
}

export function readVolunteerContact(
  input: string,
  expectedJobId: string,
  expectedOtherRole: VolunteerRole,
): VolunteerContact {
  if (input.length > 512) throw Error("This peer contact is too long.");
  const fields = decode(input.trim(), contactPrefix, 448);
  const [jobId, role, identity, fingerprint] = fields;
  if (
    fields.length !== 4 ||
    !isRole(role) ||
    role !== expectedOtherRole ||
    jobId !== expectedJobId ||
    !jobPattern.test(expectedJobId) ||
    typeof identity !== "string" ||
    typeof fingerprint !== "string"
  )
    throw Error(
      "This contact belongs to a different invitation or participant.",
    );
  const contact = { version: 1 as const, role, identity, fingerprint };
  validateContact(contact, expectedOtherRole);
  return contact;
}
