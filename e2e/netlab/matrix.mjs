import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { copy, downloadHash } from "../private-group-browser.mjs";

const rows = [
  ["cone", "cone", "cone", "direct"],
  ["restricted", "restricted", "restricted", "direct"],
  ["symmetric-cone", "symmetric", "cone", "direct"],
  ["symmetric-restricted", "symmetric", "restricted", "blocked"],
  ["symmetric-symmetric", "symmetric", "symmetric", "blocked"],
  ["upgrade", "symmetric", "restricted", "relay-upgrade"],
  ["capacity", "symmetric", "restricted", "relay-capacity"],
  ["direct-allocation", "cone", "cone", "relay-unused"],
  ["slow", "restricted", "restricted", "slow", 2000, 150],
  ["clock-behind", "restricted", "restricted", "direct", 50000, 20, -5000],
  ["clock-ahead", "restricted", "restricted", "direct", 50000, 20, 5000],
  ["dual-stack", "restricted", "restricted", "dual-stack"],
  ["dual-stack-mic-permission", "restricted", "restricted", "dual-stack"],
];
const [command, selected] = process.argv.slice(2);
if (command === "--list") {
  console.log(rows.map(([name]) => name).join("\n"));
  process.exit(0);
}
const row = rows.find(([name]) => name === selected);
if (!row) throw Error("Unknown lab row");
const [name, natA, natB, expected, kbit = 50000, rttMs = 20, offsetMs = 0] =
  row;
if (command === "--settings") {
  console.log(
    [natA, natB, kbit, rttMs, Number(expected === "dual-stack")].join(" "),
  );
  process.exit(0);
}
assert.equal(command, "--run");
const dir = process.env.NETLAB_WORK;
const ns = execFileSync("ip", ["netns", "identify"], {
  encoding: "utf8",
}).trim();
assert.equal(ns, process.env.NETLAB_ID + "-internet");
assert.equal(
  execFileSync("getent", ["ahostsv4", "p2party.com"], {
    encoding: "utf8",
  }).split(/\s/)[0],
  "198.19.0.1",
);
const site = "https://p2party.com";
const engineName = process.env.NETLAB_BROWSER ?? "chromium";
const engine = { chromium, firefox, webkit }[engineName];
assert(engine);
const resultPath = process.env.NETLAB_RESULTS;
const calibration = await Promise.all(
  ["a", "b"].map(async (side) =>
    JSON.parse(
      await readFile(join(dir, "calibration-" + side + ".json"), "utf8"),
    ),
  ),
);
const bookings = () =>
  Number(
    execFileSync(
      "psql",
      [
        "-XAt",
        "postgresql://netlab@127.0.0.1:58432/rooms",
        "-c",
        "SELECT count(*) FROM p2party_rendezvous.bookings WHERE price=0",
      ],
      { encoding: "utf8" },
    ).trim(),
  );
const digest = (bytes) => createHash("sha512").update(bytes).digest("hex");
const btn = (page, label) =>
  page.getByRole("button", { name: label, exact: true });

// Record only known interface copy. Other text can include a room name or an invitation.
async function visibleStages(page) {
  const stages = [
    "Room server unavailable",
    "Waiting for others",
    "Peer found. Connecting",
    "Peer connection failed",
    "Checking in with the server",
    "Connecting to the room server",
    "Enter the four PIN words in order",
    "Enter the PIN or paste your invitation.",
    "You and 1 other",
    "Waiting for a free introduction",
    "Waiting for an online group host",
    "Looking for the other browser",
    "Found the other browser. Checking the invitation",
    "Invitation verified. Exchanging connection details",
    "Opening the direct connection between your browsers",
    "Direct connection open. Checking its certificate",
    "Certificate verified. Setting up encryption",
    "Secure connection ready. Your browsers are confirming group membership",
    "The guest authorization is outside its time window",
    "The browsers found each other, but the direct connection timed out",
    "The browsers did not find each other before the introduction ended",
    "The browsers found each other, but the secure connection did not finish in time",
    "Both people checked in, but the browsers could not find each other through the stores",
    "Couldn’t join the group",
    "Joining the group",
    "2 group members",
  ];
  return page.evaluate(
    (known) => known.filter((label) => document.body.innerText.includes(label)),
    stages,
  );
}

async function report(page) {
  const button = btn(page, "Copy connection report");
  const visible = button.filter({ visible: true }).first();
  if (!(await visible.isVisible())) {
    // The member-kept room keeps its report in the members list; a named
    // room keeps it under Advanced diagnostics.
    const opener = page
      .locator("details:not([open]) > summary")
      .filter({ hasText: /^\d+ members?$/ })
      .first();
    if (await opener.isVisible()) await opener.click({ timeout: 1500 });
  }
  if (!(await visible.isVisible())) return "";
  await page.evaluate(() => {
    window.__groupClipboard = "";
  });
  await visible.click({ timeout: 1500 });
  const value = await page.evaluate(() => window.__groupClipboard);
  return /^\+0ms invitation-opened(?:\n\+\d+ms [a-z-]+(?: [a-zA-Z0-9]+=(?:-?\d+|true|false|host|srflx|prflx|relay))*)*$/.test(
    value,
  )
    ? value
    : "";
}

async function newPeer(browser, side, counters) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
    viewport:
      side === "a" ? { width: 1366, height: 768 } : { width: 390, height: 844 },
  });
  if (name === "dual-stack-mic-permission" && side === "a")
    await context.grantPermissions(["microphone"], { origin: site });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.__groupClipboard = value;
        },
      },
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(75000);
  if (side === "b" && offsetMs)
    await page.clock.setSystemTime(Date.now() + offsetMs);
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/service/relay-grant")
      counters.grants++;
  });
  page.on("websocket", (ws) =>
    ws.on("framesent", ({ payload }) => {
      if (typeof payload === "string" && payload.startsWith("{")) {
        try {
          if (JSON.parse(payload).type === "relay-grant") counters.grants++;
        } catch {
          /* Non-JSON frame. */
        }
      }
    }),
  );
  return page;
}

async function clockOffset(page, expectedMs) {
  const before = Date.now();
  const observed = await page.evaluate(() => Date.now());
  const after = Date.now();
  assert(
    observed >= before + expectedMs - 150 &&
      observed <= after + expectedMs + 150,
    "Browser clock calibration failed in the room",
  );
  return Math.round(observed - (before + after) / 2);
}

async function joinRoom(kind, host, guest, progress) {
  await host.goto(site);
  if (kind === "members") {
    progress("host chooses Create a room, creates it and copies the link");
    await btn(host, "Create a room").click();
    await btn(host.getByRole("dialog"), "Create room").click();
    const invitation = new URL(await copy(host, "Copy link"));
    assert.equal(invitation.origin, site);
    assert.ok(invitation.hash);
    const start = performance.now();
    progress("guest opens the member-kept invitation");
    await guest.goto(invitation.href, { waitUntil: "domcontentloaded" });
    await btn(guest.getByRole("dialog"), "Join").click();
    return start;
  }
  progress("host opens a named room from Join with words and a PIN");
  await btn(host, "Join a room").click();
  await host
    .getByLabel("Link or room name")
    .fill("netlab " + ["otter", "maple", "comet"][Date.now() % 3]);
  await host
    .getByLabel("Four-word PIN", { exact: true })
    .fill(
      Array.from(
        { length: 4 },
        (_, i) =>
          ["abandon", "ability", "able", "about", "above", "absent"][
            (Date.now() >> (i * 3)) % 6
          ],
      ).join(" "),
    );
  await host
    .locator("#home-join-form")
    .getByRole("button", { name: "Join room" })
    .click();
  const pin = await host.locator("[data-room-invite-pin]").innerText();
  const roomName = await host.locator("[data-room-invite-name]").innerText();
  progress("host copies the named invitation");
  const invitation = await copy(host, "Copy invite");
  const link = new URL(invitation.split("\n")[0].replace(/^Join me at /, ""));
  assert.equal(link.origin, site);
  progress("guest opens the named invitation and enters the PIN");
  await guest.goto(link.href);
  await guest
    .getByRole("heading", { name: "Join " + roomName, exact: true })
    .waitFor();
  await guest.getByLabel("Four-word PIN", { exact: true }).fill(pin);
  const start = performance.now();
  progress("guest consents and enters the named room");
  await btn(guest, "Join room").click();
  await guest.waitForURL(/\/r\/#local\./u);
  return start;
}

async function sendMessage(kind, from, to, body) {
  await Promise.all(
    [from, to].map((page) =>
      (kind === "members"
        ? page
            .getByRole("list", { name: "Room members" })
            .getByRole("listitem")
            .nth(1)
        : page.getByRole("status").filter({ hasText: "You and 1 other" })
      )
        .first()
        .waitFor(),
    ),
  );
  const input =
    kind === "members"
      ? from.getByPlaceholder("Write a message…")
      : from.getByRole("textbox", { name: "Message", exact: true });
  await input.fill(body);
  await btn(from, "Send message").click();
  if (kind === "members") {
    const item = to
      .getByRole("list", { name: "Group messages" })
      .getByRole("listitem")
      .filter({ hasText: body })
      .first();
    await item.waitFor();
    const author = await item.locator("strong").innerText();
    assert.equal((await item.innerText()).slice(author.length).trim(), body);
  } else {
    await to.getByText(body, { exact: true }).first().waitFor();
  }
}

async function sendFile(kind, from, to, name, size) {
  const bytes = randomBytes(size);
  const input =
    kind === "members"
      ? 'section[aria-label="Group conversation"] input[type="file"]'
      : '.chat-composer input[type="file"]';
  await from.locator(input).setInputFiles({
    name,
    buffer: bytes,
    mimeType: "application/octet-stream",
  });
  if (kind === "members") {
    assert.equal(await downloadHash(to, name), digest(bytes));
    return;
  }
  await to
    .getByRole("button", { name: new RegExp(name.replaceAll(".", "\\.")) })
    .click();
  const [download] = await Promise.all([
    to.waitForEvent("download"),
    to.getByRole("menuitem", { name: "Download file" }).click(),
  ]);
  assert.equal(download.suggestedFilename(), name);
  const hash = createHash("sha512");
  for await (const chunk of await download.createReadStream())
    hash.update(chunk);
  assert.equal(hash.digest("hex"), digest(bytes));
}

async function run(kind, browsers) {
  const fields = {
    row: name,
    kind,
    browser: engineName,
    version: browsers[0].version(),
    calibration,
    natA,
    natB,
    kbit,
    rttMs,
    offsetMs,
    ...(expected === "dual-stack" && {
      hostReachedHubOverIPv6: true,
      guestHasIPv6Route: false,
      hostMicrophonePermission:
        name === "dual-stack-mic-permission" ? "granted" : "default",
    }),
  };
  if (expected.startsWith("relay-")) {
    return {
      ...fields,
      status: "pending",
      reason:
        "Requires the live, capped relay role in this isolated stack (Task 4b)",
    };
  }
  const counters = { grants: 0 };
  const pages = [];
  const before = bookings();
  let stage = "open invitation";
  let outcome = { status: "fail", reason: "No outcome" };
  let reports = [];
  let visibleStatus;
  let observedOffsetsMs;
  try {
    for (const [i, side] of ["a", "b"].entries())
      pages.push(await newPeer(browsers[i], side, counters));
    const [host, guest] = pages;
    const start = await joinRoom(kind, host, guest, (step) => {
      stage = step;
    });
    stage = "verify both clocks in the room";
    observedOffsetsMs = await Promise.all([
      clockOffset(host, 0),
      clockOffset(guest, offsetMs),
    ]);
    if (expected === "blocked") {
      stage =
        "both browsers explain the blocked direct connection within 20 seconds";
      await Promise.all(
        pages.map((page) =>
          page
            .getByText(
              /networks won[’']t let these browsers connect directly|networks block a direct connection/i,
            )
            .first()
            .waitFor({
              timeout: Math.max(1, 20000 - (performance.now() - start)),
            }),
        ),
      );
      assert(performance.now() - start <= 20000);
      outcome = {
        status: "pass",
        evidence: "Both browsers displayed the direct-connection failure",
        elapsedMs: Math.round(performance.now() - start),
      };
    } else {
      stage = "recipient sees host message";
      const firstText = "Netlab message for the guest";
      const delivered = sendMessage(kind, host, guest, firstText).then(
        () => "delivered",
      );
      const slow = expected === "slow" && kind === "members";
      const result = slow
        ? await Promise.race([
            delivered,
            guest
              .getByText(/too slow for a private introduction/i)
              .first()
              .waitFor()
              .then(() => "too slow"),
          ])
        : await delivered;
      if (result === "too slow") {
        await btn(
          guest,
          "Use words and a PIN instead (our server will see who joins)",
        ).click();
        await guest.getByLabel("Two-word room name").waitFor();
        outcome = {
          status: "pass",
          evidence: "Guest saw the slow-link explanation and named-room action",
        };
      } else {
        const firstMessageMs = Math.round(performance.now() - start);
        stage = "host sees guest message";
        await sendMessage(kind, guest, host, "Netlab reply for the host");
        stage = "guest downloads and hashes the host file";
        await sendFile(kind, host, guest, "from-host.bin", 1000000);
        stage = "host downloads and hashes the guest file";
        await sendFile(kind, guest, host, "from-guest.bin", 1000000);
        stage =
          "both connection reports show the direct pair and a message acknowledgment";
        reports = await Promise.all(pages.map(report));
        for (const value of reports) {
          assert.match(
            value,
            /ice-connected[^\n]*localType=(?:host|srflx|prflx) remoteType=(?:host|srflx|prflx)/,
          );
          assert.match(value, /first-ack/);
        }
        outcome = {
          status: "pass",
          firstMessageMs,
          evidence:
            "Text and SHA-512 of 1,000,000 received bytes in each direction",
        };
        if (name === "dual-stack-mic-permission") {
          stage = "the dual-stack browser reports its global IPv6 candidate";
          assert.match(reports[0], /globalIPv6=true/);
        }
      }
    }
  } catch {
    outcome = { ...outcome, status: "fail", reason: stage };
    visibleStatus = await Promise.all(
      pages.map((page) => visibleStages(page).catch(() => [])),
    );
  } finally {
    if (!reports.length)
      for (const page of pages)
        reports.push(await report(page).catch(() => ""));
    for (const page of pages)
      await page
        .context()
        .close()
        .catch(() => {});
  }
  const spent = bookings() - before;
  if (spent !== (kind === "members" ? 1 : 0) || counters.grants !== 0) {
    outcome = {
      ...outcome,
      status: "fail",
      reason: [outcome.reason, "Unexpected reservation or relay request count"]
        .filter(Boolean)
        .join(". "),
    };
  }
  return {
    ...fields,
    ...outcome,
    reservations: spent,
    relayRequests: counters.grants,
    reports,
    visibleStatus,
    observedOffsetsMs,
  };
}

const browsers = [];
try {
  for (const side of ["a", "b"])
    browsers.push(
      await engine.connect(
        "ws+unix://" + join(dir, side + ".sock") + ":/netlab",
      ),
    );
  for (const kind of ["named", "members"]) {
    const result = await run(kind, browsers);
    await appendFile(resultPath, JSON.stringify(result) + "\n");
    console.log(
      result.row,
      kind,
      result.status,
      result.reason ?? result.evidence,
    );
    if (result.status === "fail") process.exitCode = 1;
  }
} finally {
  await Promise.allSettled(browsers.map((b) => b.close()));
}
