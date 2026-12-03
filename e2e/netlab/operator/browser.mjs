import assert from "node:assert/strict";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";

const engineName = process.env.NETLAB_BROWSER,
  engine = { chromium, firefox, webkit }[engineName];
const dir = process.env.NETLAB_WORK,
  inventory = process.env.NETLAB_MIC === "1";
const nativeFirefox =
  inventory &&
  engineName === "firefox" &&
  process.env.NETLAB_FIREFOX_PROMPT === "1";
const members = inventory ? ["A", "B"] : ["A", "B", "C"];
const app = "https://p2party.com",
  button = (p, name) => p.getByRole("button", { name, exact: true });
const browsers = [],
  contexts = [],
  pages = [],
  permissions = {},
  deliveries = {};
function install() {
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (value) => {
        window.__copy = value;
      },
    },
  });
  const setRemote = RTCPeerConnection.prototype.setRemoteDescription;
  const descriptions = [];
  window.__sdpInventory = descriptions;
  const addressClass = (input) => {
    const x = (input || "").toLowerCase();
    if (!x || x === "0.0.0.0" || x === "::") return "redacted";
    if (x.endsWith(".local")) return "mdns";
    if (x.includes(":"))
      return /^fe[89ab]/.test(x)
        ? "ipv6LinkLocal"
        : x === "::1"
          ? "ipv6Loopback"
          : /^(fc|fd)/.test(x)
            ? "ipv6Ula"
            : "ipv6Global";
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(x)) {
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x))
        return "ipv4Private";
      if (x.startsWith("127.")) return "ipv4Loopback";
      if (x.startsWith("169.254.")) return "ipv4LinkLocal";
      if (/^198\.(18|19)\./.test(x)) return "ipv4LabWan";
      return "ipv4Other";
    }
    return "hostname";
  };
  RTCPeerConnection.prototype.setRemoteDescription = async function (desc) {
    const result = await setRemote.apply(this, arguments);
    if (!desc?.sdp) return result;
    const candidate = {},
      related = {},
      connection = {};
    const incr = (out, k) => {
      out[k] = (out[k] || 0) + 1;
    };
    for (const line of desc.sdp.split(/\r?\n/)) {
      if (line.startsWith("a=candidate:")) {
        const fields = line.slice(2).trim().split(/\s+/);
        const i = fields.indexOf("typ"),
          ri = fields.indexOf("raddr");
        const type = ["host", "srflx", "prflx", "relay"].includes(fields[i + 1])
          ? fields[i + 1]
          : "other";
        incr(candidate, type + "." + addressClass(fields[4]));
        if (ri !== -1) incr(related, type + "." + addressClass(fields[ri + 1]));
      } else if (line.startsWith("c=IN "))
        incr(connection, addressClass(line.trim().split(/\s+/)[2]));
    }
    descriptions.push({ type: desc.type, candidate, related, connection });
    return result;
  };
}
async function roster(p, n) {
  await p.waitForFunction(
    (n) =>
      document.querySelectorAll('ul[aria-label="Group members"] li').length ===
      n,
    n,
    { timeout: 75000 },
  );
}
async function text(from, to, msg) {
  await from.getByRole("textbox", { name: "Message", exact: true }).fill(msg);
  await button(from, "Send message").click();
  await to
    .getByRole("list", { name: "Group messages" })
    .getByText(msg)
    .waitFor();
}
let phase = "connect controllers",
  start = 0;
try {
  for (const name of members) {
    const b = await engine.connect(
      "ws+unix://" + join(dir, name.toLowerCase() + ".sock") + ":/netlab",
    );
    browsers.push(b);
    const c = await b.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: "block",
      viewport: { width: 1100, height: 760 },
    });
    contexts.push(c);
    let granted = false;
    if (inventory && name === "B" && !nativeFirefox)
      try {
        await c.grantPermissions(["microphone"], { origin: app });
        granted = true;
      } catch {}
    permissions[name] = {
      requestedSynthetic: inventory && name === "B",
      grantAccepted: granted,
    };
    await c.addInitScript(install);
    const p = await c.newPage();
    p.setDefaultTimeout(75000);
    pages.push(p);
  }
  start = Date.now();
  await writeFile(join(dir, "started"), String(start));
  phase = "open cold founder page";
  await pages[0].goto(app);
  await button(pages[0], "Create a room").click();
  await button(pages[0], "Create peer-hosted group").click();
  await button(pages[0], "Copy invitation").click();
  const copied = await pages[0].evaluate(() => window.__copy);
  const invite = new URL(copied);
  assert.equal(invite.origin, app);
  for (let i = 1; i < pages.length; i++) {
    const p = pages[i],
      member = members[i];
    phase = "open cold guest " + member;
    await p.goto(app + "/" + invite.hash);
    await button(p, "Join").waitFor();
    if (nativeFirefox && member === "B") {
      phase = "request native synthetic microphone";
      const before = await p.evaluate(
        async () =>
          (await navigator.permissions.query({ name: "microphone" })).state,
      );
      assert.equal(before, "prompt");
      await p.evaluate(() => {
        const request = document.createElement("button");
        request.textContent = "Lab synthetic microphone";
        request.style.cssText =
          "position:fixed;inset:0 auto auto 0;z-index:2147483647;";
        request.onclick = () => {
          request.remove();
          navigator.mediaDevices.getUserMedia({ audio: true }).then(
            (s) => (window.__simMic = s),
            (e) => (window.__micError = e.name),
          );
        };
        const join = [...document.querySelectorAll("button")].find(
          (el) =>
            el.textContent.trim() === "Join" && el.getClientRects().length,
        );
        (
          join?.closest("dialog[open], [role=dialog]") ||
          join?.parentElement ||
          document.body
        ).append(request);
      });
      await button(p, "Lab synthetic microphone").focus();
      await p.keyboard.press("Enter");
      await writeFile(join(dir, "request-native-mic"), "");
      phase = "await native synthetic microphone";
      await p.waitForFunction(
        () =>
          window.__simMic
            ?.getAudioTracks()
            ?.some((t) => t.readyState === "live") || !!window.__micError,
        {},
        { timeout: 20000 },
      );
      const observed = await p.evaluate(async () => ({
        permission: (await navigator.permissions.query({ name: "microphone" }))
          .state,
        activeTrack: !!window.__simMic
          ?.getAudioTracks()
          ?.some((t) => t.readyState === "live"),
        trackError: window.__micError || null,
      }));
      Object.assign(permissions[member], observed, {
        permissionBefore: before,
        nativeFirefoxPrompt: true,
      });
      assert.equal(observed.permission, "granted");
      assert.equal(observed.activeTrack, true);
    } else if (inventory && member === "B") {
      const observed = await p.evaluate(async (shouldOpen) => {
        let permission = "unreported";
        try {
          permission = (
            await navigator.permissions.query({ name: "microphone" })
          ).state;
        } catch {}
        let activeTrack = false,
          trackError = null;
        if (shouldOpen) {
          const result = await Promise.race([
            navigator.mediaDevices.getUserMedia({ audio: true }).then(
              (stream) => {
                window.__simMic = stream;
                return stream
                  .getAudioTracks()
                  .some((t) => t.readyState === "live");
              },
              (e) => {
                trackError = e.name;
                return false;
              },
            ),
            new Promise((ok) =>
              setTimeout(() => {
                if (!window.__simMic) trackError = "timeout";
                ok(false);
              }, 4500),
            ),
          ]);
          activeTrack = !!result;
        }
        return { permission, activeTrack, trackError };
      }, permissions[member].grantAccepted);
      Object.assign(permissions[member], observed);
    }
    phase = "join guest " + member;
    const when = Date.now();
    await button(p, "Join").click();
    await Promise.all([roster(p, i + 1), roster(pages[0], i + 1)]);
    await text(p, pages[0], member + " to founder");
    await text(pages[0], p, "founder reply " + member);
    deliveries[member] = { oneTap: true, twoWayMs: Date.now() - when };
    if (i === 2) {
      await text(p, pages[1], "third member to second");
      await text(pages[1], p, "second replies to third");
      deliveries.BC = true;
    }
  }
  phase = "complete";
} catch (e) {
  console.error("Observed error in stage", phase, e.name);
  process.exitCode = 1;
} finally {
  const inventoryOut = {};
  for (let i = 0; i < pages.length; i++) {
    const name = members[i];
    inventoryOut[name] = await pages[i]
      .evaluate(async () => {
        let grant = "unreported";
        try {
          grant = (await navigator.permissions.query({ name: "microphone" }))
            .state;
        } catch {}
        return {
          permission: grant,
          activeSyntheticMic: !!window.__simMic
            ?.getAudioTracks()
            ?.some((t) => t.readyState === "live"),
          receivedDescriptions: window.__sdpInventory || [],
        };
      })
      .catch(() => ({ unavailable: true }));
  }
  const endedAt = Date.now();
  if (start) await writeFile(join(dir, "stop-capture"), String(endedAt));
  const report = {
    engine: engineName,
    version: browsers[0]?.version(),
    phase,
    start,
    endedAt,
    deliveries,
    permissions,
    inventory: inventoryOut,
  };
  await writeFile(join(dir, "browser.json"), JSON.stringify(report));
  console.log(
    JSON.stringify({
      engine: engineName,
      version: report.version,
      phase,
      deliveries,
      permissions,
      ms: endedAt - start,
    }),
  );
  await Promise.allSettled(contexts.map((c) => c.close()));
  await Promise.allSettled(browsers.map((b) => b.close()));
}
