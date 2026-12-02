function localPort(value) {
  return (
    /^\d{4,5}$/.test(value ?? "") &&
    Number(value) > 5000 &&
    Number(value) <= 65535
  );
}

export function hostedFixture(origin) {
  const site = new URL(origin);
  const proxy = process.env.BLIND_HOSTED_LOOPBACK_PORT;
  const stun = process.env.BLIND_HOSTED_LOOPBACK_STUN_PORT ?? "57590";
  if (
    site.hostname !== "127.0.0.1" ||
    !localPort(site.port) ||
    !localPort(proxy) ||
    !localPort(stun)
  )
    throw Error(
      "Use a loopback site and BLIND_HOSTED_LOOPBACK_PORT above 5000.",
    );
  return { proxy, stun };
}

/** Playwright serializes this function into the browser. Preserve the app's
 * choice to use STUN, routing its configured service to the local fixture. */
export function localStunService(port) {
  const PeerConnection = RTCPeerConnection;
  window.RTCPeerConnection = class extends PeerConnection {
    constructor(configuration) {
      super({
        ...configuration,
        iceServers: configuration?.iceServers?.map((server) => ({
          ...server,
          urls: [server.urls]
            .flat()
            .map((url) =>
              url === "stun:stun.p2party.com:3478"
                ? "stun:127.0.0.1:" + port
                : url,
            ),
        })),
      });
    }
  };
}
