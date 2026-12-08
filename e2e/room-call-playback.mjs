import assert from "node:assert/strict";

const voice = "Mute all incoming audio";
const video = "Hide all incoming video";
const onScreen = (p, label) =>
  p.getByRole("button", { name: label, exact: true }).filter({ visible: true });

async function openSettings(page, person, expectedStatus) {
  const action = person ? `Playback options for ${person}` : "Incoming media";
  const row = expectedStatus
    ? page
        .locator('ul[aria-label="Room members"]')
        .getByRole("button", { name: action, exact: true })
        .filter({ visible: true })
        .first()
    : onScreen(page, action).first();
  if (!(await row.isVisible()))
    await onScreen(page, "Open room menu").first().click();
  if (expectedStatus)
    assert.equal(await row.getAttribute("aria-description"), expectedStatus);
  await row.click();
  const dialog = page.getByRole("dialog", { name: "Incoming media" });
  await dialog.getByRole("heading", { name: "Incoming media" }).waitFor();
  return dialog;
}

async function closeSettings(page, keyboard = false) {
  const dialog = page.getByRole("dialog", { name: "Incoming media" });
  if (keyboard) await page.keyboard.press("Escape");
  else await dialog.getByRole("button", { name: "Done" }).click();
  await dialog
    .getByRole("heading", { name: "Incoming media" })
    .waitFor({ state: "hidden" });
  const drawer = onScreen(page, "Close room menu");
  if (await drawer.isVisible()) await drawer.click();
}

const checkbox = (dialog, name) =>
  dialog.getByRole("checkbox", { name, exact: true });
const memberName = (page) =>
  page
    .locator('ul[aria-label="Room members"] li')
    .filter({ hasText: " · You" })
    .locator("bdi")
    .first()
    .textContent();

const panel = (page) =>
  page.getByRole("region", { name: "Room call", exact: true });

const screenshotPath = (name) =>
  process.env.ROOM_CALL_GRID_SHOT?.replace(/\.png$/, `-${name}.png`);

export async function inspectVoiceStage(page) {
  const stage = panel(page);
  const row = stage.locator(".call-peer.call-without-picture");
  await row.getByRole("button", { name: /^Mute audio from/ }).waitFor();
  const layout = await row.evaluate((tile) => {
    const bounds = (selector) =>
      tile.querySelector(selector).getBoundingClientRect();
    const buttons = [...tile.querySelectorAll(".call-icon")];
    const controlsHaveOwnBackground = buttons.every(
      (button) =>
        Number.parseFloat(getComputedStyle(button, "::before").width) <=
        button.clientWidth,
    );
    const avatar = bounds(".call-avatar"),
      name = bounds(".call-peer-name"),
      mute = bounds(".call-audio button");
    return (
      controlsHaveOwnBackground &&
      avatar.width > 0 &&
      avatar.right <= name.left + 1 &&
      name.right <= mute.left + 1 &&
      mute.width >= 44
    );
  });
  assert(
    layout,
    "Voice-only rows give the participant and mute control their own space",
  );
  if (screenshotPath("voice"))
    await stage.screenshot({ path: screenshotPath("voice") });
}

export async function inspectTwoPersonStage(page) {
  const stage = panel(page);
  const footage = await stage.evaluate((el) => {
    const self = el
      .querySelector('video[aria-label="Your camera preview"]')
      .getBoundingClientRect();
    const remote = el
      .querySelector('video[aria-label^="Video from "]')
      .getBoundingClientRect();
    return {
      selfWidth: self.width,
      remoteWidth: remote.width,
      isInset:
        self.left > remote.left &&
        self.right < remote.right &&
        self.top > remote.top &&
        self.bottom < remote.bottom,
    };
  });
  assert(footage.isInset && footage.remoteWidth > 2.5 * footage.selfWidth);
  if (screenshotPath("duet"))
    await stage.screenshot({ path: screenshotPath("duet") });
}

async function exerciseCallChat(receiver, senders, say) {
  const [first, second] = senders;
  const log = receiver.getByRole("log", { name: "Messages in this room" });
  const composer = receiver.getByRole("textbox", { name: "Message" });
  const geometry = () =>
    log.evaluate((el) => ({
      top: el.scrollTop,
      gap: el.scrollHeight - el.scrollTop - el.clientHeight,
      height: el.clientHeight,
    }));
  const atLatest = () =>
    receiver.waitForFunction(
      () => {
        const el = document.querySelector('[role="log"]');
        return el.scrollHeight - el.scrollTop - el.clientHeight <= 3;
      },
      null,
      { timeout: 10000 },
    );
  const shape = async (message) => {
    const bubble = await log.getByText(message, { exact: true }).boundingBox();
    const transcript = await log.boundingBox(),
      input = await composer.boundingBox();
    assert(bubble && transcript && input);
    assert(
      transcript.height >= 44 &&
        bubble.height > 0 &&
        bubble.y + bubble.height <= input.y + 1 &&
        bubble.y >= transcript.y - 2,
    );
    return {
      transcriptHeight: Math.round(transcript.height),
      composerBelowLatestBubble: true,
    };
  };
  await say(first, receiver, "Can you hear me clearly?");
  await say(receiver, second, "Yes, I can hear both of you.");
  const last = "Great. Let's start with the first slide.";
  await say(second, receiver, last);
  await atLatest();
  const initial = await shape(last);
  assert.equal(
    await receiver
      .locator('[aria-label="Room words"]:visible,[aria-label="PIN"]:visible')
      .count(),
    0,
  );
  if (screenshotPath("chat"))
    await receiver.screenshot({ path: screenshotPath("chat") });
  const stage = panel(receiver);
  const players = await stage.evaluateHandle((el) =>
    [...el.querySelectorAll("audio[aria-label], video[aria-label]")].map(
      (player) => ({
        player,
        src: player.src,
        time: player.currentTime,
      }),
    ),
  );
  await stage.getByRole("button", { name: "Compact call view" }).click();
  await atLatest();
  const compact = await shape(last);
  assert(compact.transcriptHeight > initial.transcriptHeight + 50);
  await receiver.waitForFunction(
    (before) =>
      before.length === 5 &&
      before.every(
        ({ player, src, time }) =>
          player.isConnected &&
          !player.paused &&
          player.src === src &&
          player.currentTime > time,
      ),
    players,
    { timeout: 10000 },
  );
  if (screenshotPath("compact"))
    await receiver.screenshot({ path: screenshotPath("compact") });
  await stage.getByRole("button", { name: "Expand call view" }).click();
  await stage.getByRole("button", { name: "Compact call view" }).waitFor();
  assert(
    await players.evaluate((before) =>
      before.every(
        ({ player, src }) => player.isConnected && player.src === src,
      ),
    ),
  );
  await players.dispose();
  for (const text of [
    "I have the notes open.",
    "Let's review the first question.",
    "The sound is clear here.",
    "The second camera is steady now.",
    "I can see the diagram.",
    "I'll add a note for the team.",
    "The last change looks good.",
    "We can move on to the next part.",
  ])
    await say(first, receiver, text);
  await atLatest();
  const bounds = await log.boundingBox();
  await receiver.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await receiver.mouse.wheel(0, -1500);
  await receiver.waitForFunction(
    () => {
      const el = document.querySelector('[role="log"]');
      return el.scrollTop < 3 && el.scrollHeight - el.clientHeight > 20;
    },
    null,
    { timeout: 10000 },
  );
  const reading = await geometry();
  const unread = "I'll wait here while you catch up.";
  await say(second, first, unread);
  const jump = receiver.getByRole("button", {
    name: "New messages",
    exact: true,
  });
  await jump.waitFor({ timeout: 15000 });
  assert(Math.abs((await geometry()).top - reading.top) < 4);
  await jump.click();
  await atLatest();
  await jump.waitFor({ state: "hidden", timeout: 10000 });
  await shape(unread);
  const viewport = receiver.viewportSize();
  let keyboard;
  if (viewport.width < 600) {
    try {
      await composer.focus();
      await receiver.setViewportSize({ width: viewport.width, height: 365 });
      const shortMessage = "I can still type with the call open.";
      await say(receiver, first, shortMessage);
      await atLatest();
      keyboard = await shape(shortMessage);
      const visible = await panel(receiver).evaluate((el) => {
        const panel = el.getBoundingClientRect();
        return [...el.querySelectorAll("video[aria-label]")].some((v) => {
          const r = v.getBoundingClientRect();
          return (
            r.height >= 40 &&
            r.top >= panel.top - 2 &&
            r.bottom <= panel.bottom + 2
          );
        });
      });
      assert(visible);
      if (screenshotPath("keyboard"))
        await receiver.screenshot({ path: screenshotPath("keyboard") });
    } finally {
      await receiver.setViewportSize(viewport);
    }
  }
  return {
    initial,
    compact,
    keyboard,
    sentAndReceived: true,
    retainedReadingPosition: true,
    newMessagesJumpedToLatest: true,
  };
}
const rowFor = (page, name) =>
  panel(page).getByRole("listitem", { name, exact: true });
const confirmed = async (page, kind, count, notReceiving = 2 - count) => {
  const unconfirmed = 2 - count - notReceiving;
  const full = `${count} of 2 playing your ${kind} · ${notReceiving} not receiving${unconfirmed > 0 ? ` · ${unconfirmed} unconfirmed` : ""}`;
  await panel(page)
    .getByTitle(full, { exact: true })
    .waitFor({ timeout: 30000 });
};

export async function inspectIdlePanel(pages) {
  for (const page of pages) {
    const mounted = page.locator('section[aria-label="Room call"]');
    await mounted.waitFor({ state: "attached" });
    await panel(page).waitFor({ state: "hidden" });
    assert.equal(await mounted.locator("li.call-peer").count(), 2);
    assert.equal(
      await mounted
        .locator("audio[data-room-playback], video[data-room-playback]")
        .count(),
      4,
    );
    assert.equal(await page.evaluate(() => window.__callCaptures), 0);
  }
  const guest = pages[1],
    name = await memberName(pages[0]);
  const person = await openSettings(guest, name);
  await checkbox(person, "Mute audio for me").check();
  await checkbox(person, "Mute audio for me").uncheck();
  await closeSettings(guest, true);
  await panel(guest).waitFor({ state: "hidden" });
  assert.equal(await guest.evaluate(() => window.__callCaptures), 0);
}

// Count active encoders on each sender, independently of the receiving browser's UI.
export async function watchCallEncoders(pages) {
  await Promise.all(
    pages.map((page) =>
      page.evaluate(() => {
        const active = new Set();
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function (...args) {
          const result = start.apply(this, args);
          active.add(this);
          this.addEventListener("stop", () => active.delete(this), {
            once: true,
          });
          return result;
        };
        window.__callEncoders = (kind) =>
          window.__peers.reduce(
            (count, { pc }) =>
              count +
              (pc.connectionState === "connected"
                ? pc.getSenders().filter((s) => s.track?.kind === kind).length
                : 0),
            0,
          ) +
          [...active].filter(
            (r) =>
              r.state === "recording" && r.stream.getTracks()[0]?.kind === kind,
          ).length;
      }),
    ),
  );
}

const encoders = async (page, audio, video) => {
  await page.waitForFunction(
    ([a, v]) =>
      window.__callEncoders("audio") === a &&
      window.__callEncoders("video") === v,
    [audio, video],
    { timeout: 45_000 },
  );
};

async function playback(page, kind, expected) {
  const prefix = kind === "audio" ? "Voice from " : "Video from ";
  const handle = await page.waitForFunction(
    ({ kind, prefix, expected }) => {
      const players = [...document.querySelectorAll(kind)].filter((el) =>
        el.ariaLabel?.startsWith(prefix),
      );
      if (players.length !== expected.length) return false;
      return expected.every((name) =>
        players.some(
          (el) =>
            el.ariaLabel === prefix + name &&
            el.hasAttribute("disableremoteplayback") &&
            !el.controls &&
            !el.paused &&
            el.currentTime >= 0.15 &&
            (kind === "audio" ||
              (el.videoWidth > 0 &&
                el.getVideoPlaybackQuality().totalVideoFrames > 0)),
        ),
      );
    },
    { kind, prefix, expected },
    { timeout: 55_000 },
  );
  await handle.dispose();
}

export async function blockRoomBeforeArrival(page) {
  const dialog = await openSettings(page);
  for (const kind of [voice, video]) {
    assert.equal(await checkbox(dialog, kind).isChecked(), false);
    await checkbox(dialog, kind).check();
  }
  await closeSettings(page, true);
  assert.equal(await page.evaluate(() => window.__callCaptures), 0);
  assert.deepEqual(await page.evaluate(() => window.__callIce), {
    descriptions: 0,
    candidates: 0,
    tracks: 0,
    transceivers: 0,
  });
}

export async function restoreRoomAudio(receiver, senders) {
  const names = await Promise.all([receiver, ...senders].map(memberName));
  // Both senders still hear this participant. The receiver's pre-join setting
  // prevents each sender from running an encoder for this subscriber.
  await Promise.all(
    senders.map((p, i) => playback(p, "audio", [names[0], names[2 - i]])),
  );
  await Promise.all(senders.map((p) => encoders(p, 1, 1)));
  await playback(receiver, "audio", []);
  await panel(receiver).getByLabel("Microphone on", { exact: true }).waitFor();
  await Promise.all(senders.map((p) => confirmed(p, "audio", 1)));
  const dialog = await openSettings(receiver);
  await checkbox(dialog, voice).uncheck();
  await closeSettings(receiver);
}

export async function exerciseIncomingSettings(receiver, senders, say) {
  const [self, first, second] = await Promise.all(
    [receiver, ...senders].map(memberName),
  );
  const all = [first, second];
  await onScreen(receiver, "Video call").click();
  await Promise.all(
    senders.map((p, i) => playback(p, "video", [self, all[1 - i]])),
  );
  await playback(receiver, "video", []);
  let dialog = await openSettings(receiver);
  await checkbox(dialog, video).uncheck();
  await closeSettings(receiver);
  await Promise.all(
    ["audio", "video"].map((kind) => playback(receiver, kind, all)),
  );
  await Promise.all([receiver, ...senders].map((p) => encoders(p, 2, 2)));
  const firstRow = rowFor(receiver, first);
  await receiver.waitForFunction(
    () =>
      [
        ...document.querySelectorAll(
          '[role="meter"][aria-label="Incoming voice level"]',
        ),
      ].some((m) => Number(m.getAttribute("aria-valuenow")) > 0),
    null,
    { timeout: 30000 },
  );
  const grid = await panel(receiver).evaluate((section) => ({
    tiles: [...section.querySelectorAll("video[aria-label]")].map((el) => {
      const { x, width, height, top, bottom } = el.getBoundingClientRect();
      const stage = section.getBoundingClientRect();
      return {
        x: Math.round(x),
        width: Math.round(width),
        height: Math.round(height),
        withinStage: top >= stage.top - 1 && bottom <= stage.bottom + 1,
      };
    }),
    horizontalOverflow: section.scrollWidth > section.clientWidth + 1,
  }));
  assert.equal(grid.tiles.length, 3);
  assert.equal(grid.horizontalOverflow, false);
  assert(new Set(grid.tiles.map((t) => t.x)).size >= 2);
  assert(
    grid.tiles.every(
      (t) => t.width >= 145 && t.width / t.height > 1.35 && t.withinStage,
    ),
    JSON.stringify(grid),
  );
  if (process.env.ROOM_CALL_GRID_SHOT) {
    await panel(receiver).evaluate((el) => {
      el.scrollTop = 0;
    });
    await panel(receiver).screenshot({ path: process.env.ROOM_CALL_GRID_SHOT });
  }
  const chat = await exerciseCallChat(receiver, senders, say);
  for (const p of [receiver, ...senders]) {
    await panel(p).getByLabel("Microphone on", { exact: true }).waitFor();
    assert(
      await panel(p)
        .getByLabel("Your camera preview")
        .evaluate(
          (el) =>
            el.muted &&
            el.srcObject.getVideoTracks()[0] ===
              window.__callTracks.find((t) => t.kind === "video"),
        ),
    );
    await Promise.all(["audio", "video"].map((kind) => confirmed(p, kind, 2)));
  }
  // Keep the exact DOM elements so Safari's tap permission can survive a new blob URL.
  await firstRow.evaluate((el) => {
    window.__originalCallAudio = el.querySelector("audio");
    window.__originalCallVideo = el.querySelector("video");
  });
  await firstRow.locator("audio").evaluate((el) => {
    el.volume = 0;
  });
  await firstRow
    .getByRole("button", { name: `Mute audio from ${first} for me` })
    .and(firstRow.locator('[aria-description="Muted in player"]'))
    .waitFor();
  await confirmed(senders[0], "audio", 1, 0);
  await firstRow
    .getByRole("button", { name: `Unmute player from ${first}` })
    .click();
  await confirmed(senders[0], "audio", 2);
  // Chromium normally resumes this one automatically at its next canplay.
  // Model Safari's gesture requirement on just this decoder, then use a real click.
  await firstRow.locator("video").evaluate((el, name) => {
    el.autoplay = false;
    el.play = () =>
      Promise.reject(
        new DOMException("Playback needs a gesture", "NotAllowedError"),
      );
    const accept = (event) => {
      if (
        !event.isTrusted ||
        event.target.closest("button")?.ariaLabel !== `Play video from ${name}`
      )
        return;
      document.removeEventListener("click", accept, true);
      delete el.play;
      el.autoplay = true;
    };
    document.addEventListener("click", accept, true);
    el.pause();
  }, first);
  await firstRow
    .getByRole("button", { name: `Play video from ${first}` })
    .click();
  await confirmed(senders[0], "video", 2);

  // The participant's own tile works with the keyboard. It also provides a
  // way back to room-wide settings after this particular video is hidden.
  await receiver
    .locator("figure")
    .getByRole("button", { name: `Playback options for ${first}`, exact: true })
    .press("Enter");
  dialog = receiver.getByRole("dialog", { name: "Incoming media" });
  assert.equal(
    await dialog.getByLabel("Apply to").locator("option:checked").textContent(),
    first,
  );
  await closeSettings(receiver, true);
  await firstRow
    .getByRole("button", { name: `Mute audio from ${first} for me` })
    .click();
  await playback(receiver, "audio", [second]);
  await playback(receiver, "video", all);
  await encoders(senders[0], 1, 2);
  await confirmed(senders[0], "audio", 1);
  await confirmed(senders[0], "video", 2);
  await firstRow
    .getByRole("button", { name: `Hide video from ${first} for me` })
    .click();
  await playback(receiver, "video", [second]);
  await firstRow
    .getByRole("button", { name: `Show video from ${first} for me` })
    .and(firstRow.locator('[aria-description="Hidden for you"]'))
    .waitFor();
  await confirmed(senders[0], "video", 1);
  await encoders(senders[0], 1, 1);
  await encoders(senders[1], 2, 2);
  for (const kind of ["audio", "video"]) {
    await Promise.all(
      senders.map((p, i) => playback(p, kind, [self, all[1 - i]])),
    );
  }
  await panel(receiver)
    .getByRole("button", { name: "Room playback settings" })
    .click();
  dialog = receiver.getByRole("dialog", { name: "Incoming media" });
  await checkbox(dialog, voice).check();
  await checkbox(dialog, video).check();
  await Promise.all(
    ["audio", "video"].map((kind) => playback(receiver, kind, [])),
  );
  await Promise.all(senders.map((p) => encoders(p, 1, 1)));
  await dialog.getByLabel("Apply to").selectOption({ label: first });
  for (const label of ["Mute audio for me", "Hide video for me"]) {
    assert(await checkbox(dialog, label).isChecked());
    assert(await checkbox(dialog, label).isDisabled());
  }
  await dialog.getByLabel("Apply to").selectOption("");
  await checkbox(dialog, voice).uncheck();
  await checkbox(dialog, video).uncheck();
  await closeSettings(receiver, true);
  await Promise.all(
    ["audio", "video"].map((kind) => playback(receiver, kind, [second])),
  );
  await encoders(senders[0], 1, 1);
  await encoders(senders[1], 2, 2);

  // Break this caller's original data channel. Both the local preference
  // and its addressed subscription must survive the route coming back.
  const sender = senders[0];
  const myVoice = sender.getByLabel(`Voice from ${self}`, { exact: true });
  const old = await myVoice.evaluate((el) => el.srcObject?.id ?? el.currentSrc);
  await sender.waitForFunction(() =>
    window.__peers.some((p) => p.room && p.recovery?.readyState === "open"),
  );
  await sender.evaluate(() =>
    window.__peers
      .find((p) => p.room && p.channel.readyState === "open")
      .channel.close(),
  );
  await sender.waitForFunction(
    ({ old, self }) =>
      [...document.querySelectorAll("audio")].some(
        (el) =>
          el.ariaLabel === "Voice from " + self &&
          (el.srcObject?.id ?? el.currentSrc) &&
          (el.srcObject?.id ?? el.currentSrc) !== old &&
          !el.paused &&
          el.currentTime > 0.15,
      ),
    { old, self },
    { timeout: 55_000 },
  );
  await Promise.all(
    ["audio", "video"].map((kind) => playback(receiver, kind, [second])),
  );
  await encoders(sender, 1, 1);

  // An audio-only or previously hidden participant remains reachable from the people list.
  dialog = await openSettings(
    receiver,
    first,
    "Audio muted for me. Video hidden for me",
  );
  assert(await checkbox(dialog, "Mute audio for me").isChecked());
  assert(await checkbox(dialog, "Hide video for me").isChecked());
  await checkbox(dialog, "Hide video for me").uncheck();
  await checkbox(dialog, "Mute audio for me").uncheck();
  await closeSettings(receiver);
  await Promise.all(
    ["audio", "video"].map((kind) => playback(receiver, kind, all)),
  );
  await Promise.all([receiver, ...senders].map((p) => encoders(p, 2, 2)));
  assert(
    await firstRow.evaluate(
      (el) =>
        el.querySelector("video") === window.__originalCallVideo &&
        el.querySelector("audio") === window.__originalCallAudio,
    ),
  );
  await Promise.all(
    ["audio", "video"].map((kind) => confirmed(senders[0], kind, 2)),
  );
  await onScreen(receiver, "Video call").click();
  await panel(receiver)
    .getByLabel("Your camera preview")
    .waitFor({ state: "detached" });
  await onScreen(receiver, "Voice call").click();
  await panel(receiver).waitFor({ state: "hidden" });
  assert.equal(
    await onScreen(receiver, "Voice call").getAttribute("aria-pressed"),
    "false",
  );
  const captures = await Promise.all(
    [receiver, ...senders].map((p) => p.evaluate(() => window.__callCaptures)),
  );
  assert.deepEqual(captures, [2, 2, 2]);
  for (const p of [receiver, ...senders])
    assert.deepEqual(await p.evaluate(() => window.__callIce), {
      descriptions: 0,
      candidates: 0,
      tracks: 0,
      transceivers: 0,
    });
  return {
    participantPanel: {
      grid,
      chat,
      hiddenUntilLocalOptIn: true,
      settingsReachableBeforeCapture: true,
      playbackElementsMountedBeforeOptIn: true,
      remoteVoiceLevelMeasured: true,
      selfPreviewReusedCapture: true,
      localMicrophoneAndCameraIndicators: true,
      personalPlaybackGesture: true,
      nativeAudioVolumeReflected: true,
      samePlayersAfterRecovery: true,
      perKindPlaybackAcknowledgments: true,
    },
    priorRoomBlockAppliedToLateJoiners: true,
    receiverStreamsPerKind: {
      all: 2,
      individualMute: 1,
      roomMute: 0,
      roomRestored: 1,
      routeRestored: 1,
      allRestored: 2,
    },
    remoteEncodersPerKindDuringPersonalMute: [1, 2],
    remoteEncodersPerKindDuringRoomMute: [1, 1],
    receiverOutboundStreamsPerKind: 2,
    localCaptureRequestsPerMember: captures,
    mediaIceDescriptions: 0,
    mediaIceCandidates: 0,
  };
}
