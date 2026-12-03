import { chromium, firefox, webkit } from "playwright";
import { createServer, connect } from "node:net";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const [side, engine = "chromium"] = process.argv.slice(2);
if (
  !["a", "b", "c"].includes(side) ||
  !["chromium", "firefox", "webkit"].includes(engine)
)
  throw Error("Choose a lab peer and a browser");
const ns = execFileSync("ip", ["netns", "identify"], {
  encoding: "utf8",
}).trim();
if (ns !== process.env.NETLAB_ID + "-" + side)
  throw Error("Browser outside its peer namespace");
const type = { chromium, firefox, webkit }[engine];
// WebRTC can resolve STUN names differently from normal page requests. Check
// the shipping hostname with a disposable browser so the room starts cold.
const probe = await type.launch();
try {
  const page = await probe.newPage({ ignoreHTTPSErrors: true });
  await page.goto("https://p2party.com/robots.txt");
  const reflected = await page.evaluate(async () => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.p2party.com:3478" }],
    });
    let timer;
    try {
      const gathered = new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), 15000);
        pc.onicecandidate = ({ candidate }) => {
          if (candidate?.type === "srflx") resolve(true);
          if (!candidate) resolve(false);
        };
      });
      pc.createDataChannel("calibration");
      await pc.setLocalDescription(await pc.createOffer());
      return await gathered;
    } finally {
      clearTimeout(timer);
      pc.close();
    }
  });
  if (!reflected)
    throw Error(
      engine +
        " could not gather a reflexive candidate from the lab STUN hostname",
    );
} finally {
  await probe.close();
}
const server = await type.launchServer({
  ...(process.env.NETLAB_FIREFOX_PROMPT === "1" ? { headless: false } : {}),
  ...(process.env.NETLAB_SYNTHETIC_MEDIA === "1" && engine === "chromium"
    ? { args: ["--use-fake-device-for-media-stream"] }
    : {}),
  ...(process.env.NETLAB_SYNTHETIC_MEDIA === "1" && engine === "firefox"
    ? {
        firefoxUserPrefs: {
          "media.navigator.streams.fake": true,
          ...(process.env.NETLAB_FIREFOX_PROMPT === "1"
            ? { "media.navigator.permission.fake": true }
            : {}),
        },
      }
    : {}),
  host: "127.0.0.1",
  port: 58499,
  wsPath: "/netlab",
});
// Use a filesystem socket for Playwright control. The browser has no extra
// network interface or route on which it could establish a second WebRTC path.
const control = createServer((socket) => {
  const local = connect(58499, "127.0.0.1");
  local.on("error", () => socket.destroy());
  socket.on("error", () => local.destroy());
  socket.pipe(local).pipe(socket);
}).listen(join(process.env.NETLAB_WORK, side + ".sock"));
const stop = async () => {
  control.close();
  await server.close();
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
