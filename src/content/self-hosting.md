## What you need

Rooms find each other through a signaling server, which introduces browsers and passes on their connection details but never their messages. You can run your own. This page follows the server’s [README](https://github.com/p2party/p2party-server/blob/master/README.md) and [deployment guide](https://github.com/p2party/p2party-server/blob/master/deploy/README.md); they have the detail.

- Bun 1.4.5 or newer, the JavaScript runtime the server runs on.
- PostgreSQL 14 or newer, reachable through a `postgresql://` address.
- Something in front of the server that handles HTTPS (TLS), so browsers can reach it at a `wss://` address. The server does not set up TLS itself.
- For a relay, your own TURN server, such as coturn. A relay carries encrypted traffic between two browsers that cannot connect directly. The signaling server does not start one; it only hands browsers short-lived credentials for it.

Use signaling server 0.2.0 or later with SDK 0.15. This site runs server {{signaling.server}}, which speaks only signaling protocol {{signaling.protocol}} and refuses older clients.

## Set it up

From a copy of the [server repository](https://github.com/p2party/p2party-server):

1. Install the dependencies with `bun install --frozen-lockfile`.
2. Copy `.env.example` to `.env` and set the variables listed below.
3. Generate the database client with `bun run db:generate`.
4. Create the tables with `bun run db:migrate`. It applies only the changes that have not run yet and does not reset the database.
5. Start the server with `bun run start`.
6. Put your TLS front end before it and expose the WebSocket at `wss://`.
7. Open `/health` on your server. It answers with the server’s version and the signaling protocol it speaks.

The [deployment guide](https://github.com/p2party/p2party-server/blob/master/deploy/README.md) describes the reference setup: one signaling process, PostgreSQL, Caddy for TLS and coturn for relays, and how it rolls out a new release.

## Settings the server needs

The server reads these environment variables. The [configuration table](https://github.com/p2party/p2party-server/blob/master/README.md#configuration) has the exact limits, and the README lists further optional limits.

- `DATABASE_URL`, required: the `postgresql://` address of the database. A `file:` address is refused at start-up.
- `PORT`, optional: the port the WebSocket listens on. It is 3001 if you do not set it.
- `SIGNALING_HOST`, required: the host, with any non-default port, of the public WebSocket address browsers use. Browsers sign it when they log in.
- `COTURN_SECRET`, for a relay: the secret shared with your TURN server, at least 32 bytes. Credentials are issued only when this and `COTURN_URLS` are both set.
- `COTURN_URLS`, for a relay: your relay addresses, starting with `turn:` or `turns:`, separated by commas.

There is no built-in TURN secret and no way to skip the login check.

## Point the web client at it

In a room on p2party.com, open **Settings** and enter your server’s WebSocket address under **Signaling Server URL**, for example `wss://signaling.example.com/ws`. The same dialog lists the STUN and TURN servers the browser uses. The reference client connects to the `/ws` path.

In your own app, pass the address to the SDK: `p2party.joinRoom(invite, "wss://signaling.example.com/ws")`. The [two-browser example](/developers/#send-a-message-between-two-browsers) takes it from `?server=`.
