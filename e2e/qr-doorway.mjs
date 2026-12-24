import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertGroupNetwork,
  button,
  copy,
  deliver,
  groupBrowser,
  openGroup,
  participant,
  textbox,
  transcript,
} from "./private-group-browser.mjs";
import { strayGreys } from "./surfaces.mjs";
import { decodeQR } from "qr/decode.js";

const file = resolve("dist/downloads/private-group.html");
const screenshots = resolve("logs/qr-doorway");
const invitationOrigin = "http://127.0.0.1";
const signaling = "ws://127.0.0.1:53101/ws";

async function fakeCamera(context) {
  await context.addInitScript(() => {
    const feed = document.createElement("canvas");
    feed.width = feed.height = 640;
    const paint = feed.getContext("2d");
    const sample = document.createElement("canvas");
    const sampleContext = sample.getContext("2d");
    window.__setCameraPixels = ({ pixels, size }) => {
      sample.width = sample.height = size;
      const binary = atob(pixels);
      const bytes = Uint8ClampedArray.from(binary, (char) =>
        char.charCodeAt(0),
      );
      sampleContext.putImageData(new ImageData(bytes, size, size), 0, 0);
      paint.fillStyle = "#fff";
      paint.fillRect(0, 0, feed.width, feed.height);
      paint.drawImage(sample, 120, 120, 400, 400);
    };
    const devices = navigator.mediaDevices ?? {};
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: new Proxy(devices, {
        get(target, key) {
          if (key === "getUserMedia") return async () => feed.captureStream(12);
          return Reflect.get(target, key, target);
        },
      }),
    });
  });
}

async function pumpQr(sender, recipient, label, until) {
  const image = sender.getByRole("img", { name: label, exact: true });
  let prior = "";
  let changed = 0;
  const parts = new Map();
  let assembled = "";
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (await until()) return { changed, assembled };
    const frame = await image.evaluate((canvas) => {
      const box = canvas.getBoundingClientRect();
      const display = document.createElement("canvas");
      display.width = display.height = Math.floor(box.width);
      const context = display.getContext("2d");
      context.drawImage(canvas, 0, 0, display.width, display.height);
      return {
        pixels: new Uint8Array(
          context.getImageData(0, 0, display.width, display.height).data,
        ).toBase64(),
        size: display.width,
      };
    });
    if (prior && frame.pixels !== prior) changed++;
    prior = frame.pixels;
    await recipient.evaluate(
      (source) => window.__setCameraPixels(source),
      frame,
    );
    try {
      const scanned = decodeQR({
        width: frame.size,
        height: frame.size,
        data: Buffer.from(frame.pixels, "base64"),
      });
      const parsed =
        /^P2Q1\.([0-9a-f]{8})\.(\d{1,2})\.(\d{1,2})\.([\x20-\x7e]+)$/u.exec(
          scanned,
        );
      if (parsed) {
        const [, checksum, index, total, payload] = parsed;
        const key = `${checksum}.${total}`;
        if (parts.key !== key) {
          parts.clear();
          parts.key = key;
        }
        parts.set(Number(index), payload);
        if (parts.size === Number(total))
          assembled = Array.from({ length: Number(total) }, (_, i) =>
            parts.get(i + 1),
          ).join("");
      } else if (scanned.length <= 180) assembled = scanned;
    } catch {
      // Some animation frames fall between camera exposures; later ones repeat.
    }
    if (await until()) return { changed, assembled };
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  assert.fail(
    `Camera did not read ${label}; observed ${changed} QR frame changes`,
  );
}

async function inspectLayout(page, role) {
  const layout = await page.evaluate(() => {
    const qr = document.querySelector("canvas[aria-label^='QR code']");
    const video = document.querySelector(".vol-scanner video");
    const hide = [...document.querySelectorAll("button")].find(
      (item) => item.textContent.trim() === "Hide QR code",
    );
    const scan = [...document.querySelectorAll("button")].find((item) =>
      /^(Scan QR code|Stop scanning)$/.test(item.textContent.trim()),
    );
    const submit = [...document.querySelectorAll("button")].find((item) =>
      /^(Open room code|Admit guest)$/.test(item.textContent.trim()),
    );
    const box = (node) => {
      const rect = node?.getBoundingClientRect();
      return (
        rect && {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }
      );
    };
    const visible = (node) => {
      const rect = box(node);
      if (!rect) return false;
      const fractions = [0.01, 0.5, 0.99];
      return fractions.every((x) =>
        fractions.every((y) =>
          node.contains(
            document.elementFromPoint(
              rect.left + rect.width * x,
              rect.top + rect.height * y,
            ),
          ),
        ),
      );
    };
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      viewport: innerHeight,
      qr: box(qr),
      qrVisible: qr?.width > 1 && visible(qr),
      hideVisible: visible(hide),
      video: box(video),
      scan: box(scan),
      submit: box(submit),
    };
  });
  assert.ok(layout.overflow <= 1, `${role}: ${JSON.stringify(layout)}`);
  if (role.startsWith("host-room-code"))
    assert.ok(
      layout.qrVisible &&
        layout.hideVisible &&
        layout.qr.width >= 150 &&
        Math.abs(layout.qr.width - layout.qr.height) <= 1,
      `${role}: ${JSON.stringify(layout)}`,
    );
  if (layout.video)
    assert.ok(
      layout.video.width <= 290 && layout.video.bottom <= layout.viewport * 0.8,
      `${role}: ${JSON.stringify(layout)}`,
    );
  if (layout.scan && layout.submit)
    assert.ok(
      Math.abs(
        (layout.scan.top + layout.scan.bottom) / 2 -
          (layout.submit.top + layout.submit.bottom) / 2,
      ) <= 8,
      `${role} scan control left its submit row: ${JSON.stringify(layout)}`,
    );
  return layout;
}

async function screenshotMatrix(page, role) {
  for (const [width, height] of [
    ...(role === "host-room-code"
      ? [
          [320, 568],
          [568, 320],
        ]
      : []),
    [390, 700],
    [1366, 800],
  ]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((animation) => animation instanceof CSSTransition)
            .map((animation) => animation.finished),
        );
      });
      const problems = await strayGreys(page, `${role} ${width} ${theme}`);
      assert.deepEqual(problems, []);
      await inspectLayout(page, `${role} ${width} ${theme}`);
      await page.screenshot({
        path: `${screenshots}/${role}-${width}-${theme}.png`,
        fullPage: true,
      });
    }
  }
}

async function run() {
  await mkdir(screenshots, { recursive: true });
  const browser = await groupBrowser(invitationOrigin, signaling, false);
  const people = [];
  try {
    const makeMember = async (name) => {
      const person = await participant(
        browser,
        invitationOrigin,
        signaling,
        false,
      );
      person.name = name;
      await fakeCamera(person.context);
      people.push(person);
      return person;
    };
    const host = await makeMember("River");
    const guest = await makeMember("Oak");

    await openGroup(host, {
      origin: invitationOrigin,
      entry: "offline",
      fileUrl: pathToFileURL(file).href,
      checkpoint: async () => undefined,
    });
    await textbox(host.page, "Your display name (optional)").fill(host.name);
    await button(host.page, "Create room").click();
    await button(host.page, "Copy room code").waitFor();

    const roomCode = await copy(host.page, "Copy room code");
    assert.ok(roomCode.length > 100);
    await button(host.page, "Show QR code").click();
    const qrLabel = "QR code for the room code";
    const roomCodeDialog = host.page.getByRole("dialog", {
      name: "Room code",
      exact: true,
    });
    await roomCodeDialog
      .getByRole("img", { name: qrLabel, exact: true })
      .waitFor();

    await guest.page.goto(pathToFileURL(file).href);
    await button(guest.page, "Join with a room code").click();
    await button(guest.page, "Scan QR code").click();
    await guest.page.locator(".vol-scanner video").waitFor();
    await screenshotMatrix(host.page, "host-room-code");
    const sample = await host.page
      .getByRole("img", { name: qrLabel, exact: true })
      .evaluate((canvas) => {
        const size = Math.floor(canvas.getBoundingClientRect().width);
        const display = document.createElement("canvas");
        display.width = display.height = size;
        const context = display.getContext("2d");
        context.drawImage(canvas, 0, 0, size, size);
        return {
          size,
          pixels: new Uint8Array(
            context.getImageData(0, 0, size, size).data,
          ).toBase64(),
        };
      });
    await guest.page.evaluate(
      (frame) => window.__setCameraPixels(frame),
      sample,
    );
    await screenshotMatrix(guest.page, "guest-scanner");

    const roomStart = Date.now();
    const scannedRoom = await pumpQr(
      host.page,
      guest.page,
      qrLabel,
      async () =>
        (await textbox(guest.page, "Your display name (optional)").count()) > 0,
    );
    const roomScanMs = Date.now() - roomStart;
    assert.ok(
      scannedRoom.changed >= 2,
      `Room code QR did not cycle: ${scannedRoom.changed}`,
    );
    assert.equal(
      scannedRoom.assembled,
      roomCode,
      "The room code QR did not reassemble exactly",
    );
    await button(host.page, "Hide QR code").click();
    await roomCodeDialog.waitFor({ state: "hidden" });

    await textbox(guest.page, "Your display name (optional)").fill(guest.name);
    await button(guest.page, "Join").click();
    await button(guest.page, "Show QR code").click();
    const replyLabel = "QR code for your reply";
    await guest.page
      .getByRole("img", { name: replyLabel, exact: true })
      .waitFor();
    const reply = await copy(guest.page, "Copy reply");
    await button(host.page, "Scan QR code").click();
    await host.page.locator(".vol-scanner video").waitFor();

    const replyStart = Date.now();
    const scannedReply = await pumpQr(
      guest.page,
      host.page,
      replyLabel,
      async () =>
        (await textbox(host.page, "Message").count()) > 0 &&
        (await textbox(guest.page, "Message").count()) > 0,
    );
    const replyToChatMs = Date.now() - replyStart;
    assert.ok(
      scannedReply.changed >= 2,
      `Guest reply QR did not cycle: ${scannedReply.changed}`,
    );
    assert.equal(
      scannedReply.assembled,
      reply,
      "The guest reply QR did not reassemble exactly",
    );
    await Promise.all([
      textbox(host.page, "Message").waitFor(),
      textbox(guest.page, "Message").waitFor(),
    ]);

    await deliver(host, host.name, [guest]);
    await deliver(guest, guest.name, [host]);
    assert.equal(
      await transcript(host.page).locator(".message-row").count(),
      2,
    );
    assert.equal(
      await transcript(guest.page).locator(".message-row").count(),
      2,
    );

    assertGroupNetwork(people, "offline");
    for (const person of people) {
      assert.equal(
        person.evidence.httpRequests,
        0,
        "Offline client made an HTTP(S) request",
      );
      assert.equal(
        person.evidence.webSockets,
        0,
        "Offline client opened a WebSocket",
      );
    }

    console.log(
      "QR_DOORWAY " +
        JSON.stringify({
          roomCodeLength: roomCode.length,
          replyLength: reply.length,
          roomCodeFrameChanges: scannedRoom.changed,
          replyFrameChanges: scannedReply.changed,
          roomScanMs,
          replyToChatMs,
          messages: 2,
          httpRequests: people.map(({ evidence }) => evidence.httpRequests),
          screenshots,
        }),
    );
  } finally {
    await Promise.all(people.map(({ context }) => context.close()));
    await browser.close();
  }
}

await run();
