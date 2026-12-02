import { expect, test } from "bun:test";
import {
  isVolunteerInviteFragment,
  makeVolunteerAnswer,
  makeVolunteerJob,
  makeVolunteerOffer,
  readVolunteerAnswer,
  readVolunteerContact,
  readVolunteerInvite,
  volunteerAnswerText,
  volunteerContactText,
  volunteerInviteLink,
  volunteerInviteStatus,
  volunteerInviteText,
  VOLUNTEER_DEFAULT_BYTES,
  VOLUNTEER_INTRO_MS,
  VOLUNTEER_INVITE_INPUT_LIMIT,
  VOLUNTEER_MAX_BYTES,
} from "../src/lib/volunteerInvite";
import {
  peerInviteFragment,
  privateGroupInviteFragment,
} from "../src/lib/privateGroupInviteRoute";
import { VOLUNTEER_MAX_SDP } from "../src/lib/volunteerLimits";

const start = Date.UTC(2026, 11, 1, 10);
const job = makeVolunteerJob(VOLUNTEER_DEFAULT_BYTES, start);
const sdp =
  "v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=sctp-port:5000\r\na=fingerprint:sha-256 " +
  Array(32).fill("AA").join(":") +
  "\r\n";
const offer = makeVolunteerOffer(job, "initiator", { type: "offer", sdp });
const description = { type: "answer", sdp } as const;
const contact = {
  version: 1 as const,
  role: "responder" as const,
  identity: "a1".repeat(32),
  fingerprint: "02".repeat(32),
};

test("the public website receives the same path for every invitation; the fragment and paste code open locally", () => {
  const second = makeVolunteerOffer(job, "responder", { type: "offer", sdp });
  const link = new URL(volunteerInviteLink(offer));
  expect(link.origin + link.pathname).toBe("https://p2party.com/");
  expect(link.search).toBe("");
  expect(link.hash.slice(1)).toBe(volunteerInviteText(offer));
  expect(isVolunteerInviteFragment(link.hash)).toBe(true);
  expect(
    isVolunteerInviteFragment("#p2party-volunteer-offer-v1.invalid!"),
  ).toBe(true);
  expect(isVolunteerInviteFragment("#protocol")).toBe(false);
  for (const input of [link.href, link.hash, volunteerInviteText(offer)])
    expect(readVolunteerInvite(input)).toEqual(offer);
  expect(peerInviteFragment(link.href)).toBe(link.hash);
  expect(privateGroupInviteFragment(link.href)).toBeUndefined();
  for (const prefix of [
    "https://elsewhere.test/",
    "http://p2party.com/",
    "https://p2party.com/wallet/",
    "https://p2party.com/?track=1",
    "https://user@p2party.com/",
  ]) {
    expect(peerInviteFragment(prefix + link.hash)).toBeUndefined();
  }
  expect(readVolunteerInvite(volunteerInviteLink(second))).toEqual(second);
  expect(second.jobId).toBe(offer.jobId);
  expect(makeVolunteerJob().jobId).not.toBe(job.jobId);
});

test("an expired offer remains readable but cannot be answered", () => {
  expect(job.expiresAt - job.issuedAt).toBe(VOLUNTEER_INTRO_MS);
  expect(volunteerInviteStatus(offer, start - 1)).toBe("upcoming");
  expect(volunteerInviteStatus(offer, start)).toBe("available");
  expect(volunteerInviteStatus(offer, job.expiresAt - 1)).toBe("available");
  expect(volunteerInviteStatus(offer, job.expiresAt)).toBe("expired");
  expect(readVolunteerInvite(volunteerInviteText(offer))).toEqual(offer);
  expect(() => makeVolunteerAnswer(offer, description, start - 1)).toThrow(
    "future",
  );
  expect(() => makeVolunteerAnswer(offer, description, job.expiresAt)).toThrow(
    "expired",
  );
});

test("return codes are accepted for exactly their role, job, scope and unexpired invitation", () => {
  const answer = makeVolunteerAnswer(offer, description, start);
  const code = volunteerAnswerText(answer);
  expect(readVolunteerAnswer(code, offer, start)).toEqual(answer);
  expect(() => readVolunteerInvite(code)).toThrow();
  expect(() =>
    readVolunteerAnswer(volunteerInviteText(offer), offer, start),
  ).toThrow();
  expect(() => readVolunteerAnswer(code, offer, job.expiresAt)).toThrow(
    "expired",
  );
  for (const modified of [
    { ...offer, jobId: "00".repeat(16) },
    { ...offer, role: "responder" as const },
    { ...offer, expiresAt: offer.expiresAt - 1000 },
    { ...offer, issuedAt: offer.issuedAt - 1 },
    { ...offer, maxBytes: 16 },
  ])
    expect(() => readVolunteerAnswer(code, modified, start)).toThrow(
      "different",
    );
});

test("peer contact is a separate, job-bound paste shared directly with the intended peer", () => {
  const code = volunteerContactText(job.jobId, contact);
  expect(readVolunteerContact(code, job.jobId, "responder")).toEqual(contact);
  expect(() => readVolunteerContact(code, job.jobId, "initiator")).toThrow();
  expect(() =>
    readVolunteerContact(code, "00".repeat(16), "responder"),
  ).toThrow();
  expect(() => readVolunteerInvite(code)).toThrow();
  expect(() =>
    readVolunteerContact(volunteerInviteText(offer), job.jobId, "responder"),
  ).toThrow();
  expect(() =>
    volunteerContactText(job.jobId, { ...contact, identity: "bad" }),
  ).toThrow();
});

test("reader rejects outside origins, query invitations, oversized codes, wrong field types and ambiguous tails", () => {
  const link = volunteerInviteLink(offer);
  const code = volunteerInviteText(offer);
  const prefix = code.slice(0, code.indexOf(".") + 1);
  const fields: unknown[] = [
    job.jobId,
    "initiator",
    start,
    job.expiresAt,
    job.maxBytes,
    sdp,
  ];
  const raw = (value: unknown) =>
    prefix + Buffer.from(JSON.stringify(value)).toString("base64url");
  for (const invalid of [
    link.replace("p2party.com", "elsewhere.example"),
    link.replace("/#", "/volunteer/#"),
    link.replace("https:", "http:"),
    link.replace("/#", "/?source=inbox#"),
    link.replace("/#", "/?"),
    code + "&tracker=1",
    code + "=",
    "x".repeat(VOLUNTEER_INVITE_INPUT_LIMIT + 1),
    raw([...fields, "extra"]),
    raw({ ...fields }),
    raw([job.jobId, "missing", start, job.expiresAt, 0, sdp]),
    raw([
      job.jobId,
      "initiator",
      start,
      start + VOLUNTEER_INTRO_MS + 1,
      1,
      sdp,
    ]),
    raw([job.jobId, "initiator", start, job.expiresAt, 1, sdp + "\u0000"]),
    raw([
      job.jobId,
      "initiator",
      start,
      job.expiresAt,
      1,
      sdp + "x".repeat(VOLUNTEER_MAX_SDP),
    ]),
  ])
    expect(() => readVolunteerInvite(invalid)).toThrow();
  for (const maxBytes of [0, -1, 1.5, Infinity, VOLUNTEER_MAX_BYTES + 1])
    expect(() => makeVolunteerJob(maxBytes, start)).toThrow();
  expect(makeVolunteerJob(VOLUNTEER_MAX_BYTES, start).maxBytes).toBe(
    VOLUNTEER_MAX_BYTES,
  );
});
