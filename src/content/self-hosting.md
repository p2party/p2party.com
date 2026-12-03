Run one p2party server and choose which connections it handles. A member-kept room uses browsers for its member list, chat and files. An operator can help those browsers find each other. Anyone can run the same program and publish their own address in its signed directory.

## Start a server

The following example uses server version 0.10.0 and the signaling role for named rooms. Use Bun 1.4.5 or newer, PostgreSQL 14 or newer, an HTTPS origin you control and a TLS front end that supports WebSocket upgrades. The source and release tags are in the [p2party server repository](https://github.com/p2party/p2party-server).

1. From the server checkout, install dependencies with `bun install --frozen-lockfile`.
2. Copy `.env.example` to `.env`. Set the values below and give the server process a persistent, private state directory.
3. Generate the database client with `bun run db:generate`.
4. Apply the database migrations with `bun run db:migrate`.
5. Start the selected roles with `bun run start`. Forward the public HTTPS and WebSocket requests from your TLS front end to the configured port.
6. Open `/.well-known/p2party-server.json` on your public origin. Check your operator name, the signed origin and the addresses under `roles`. The signaling health endpoint at `/health` reports the running version and protocol.

- `DATABASE_URL` is the PostgreSQL connection string for this instance.
- `PORT` is the local HTTP and WebSocket listener. For example, use `5910` behind your TLS front end.
- `SIGNALING_HOST` is the public hostname, including any non-default port. Clients bind their sign-in to that host.
- `P2PARTY_ROLES` selects the jobs this process runs. Set it to `signal` for this example.
- `P2PARTY_ORIGIN` is the public HTTPS origin named in your signed directory entry, such as `https://rooms.example.org`.
- `P2PARTY_OPERATOR_NAME` and `P2PARTY_OPERATOR_CONTACT` tell visitors who operates this instance and how to reach them.
- `P2PARTY_STATE_DIR` is an absolute path owned by the server process. Back up the operator signing key there. Keeping the key lets visitors recognize the same operator after a restart.

## Choose the roles

| Role        | What it does                                                                                                                           | What its operator can see                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `signal`    | Keeps the member list for named rooms and exchanges connection details.                                                                | The accounts, room identifiers, IP addresses and connection times of browsers that register there.                         |
| `introduce` | Books short visits to stores that carry encrypted introductions between browsers. Sponsored introductions can run with the ledger off. | Visitor IPs and times. The booking can link a guest to their host. Room membership, chat and files stay with the browsers. |
| `lookup`    | Answers STUN so a browser can learn its public IP and port.                                                                            | The source address, port and time of a lookup.                                                                             |
| `relay`     | Issues limited TURN credentials and forwards encrypted packets when browsers need a relay.                                             | The addresses at the relay, grant identity or seat, timing and traffic volume.                                             |
| `ledger`    | Serves Hazel transactions and public ledger data.                                                                                      | Requests sent to that operator, and the transactions and proofs published on the ledger.                                   |

For `introduce`, set `RENDEZVOUS_ORIGINS` to two distinct HTTPS store origins you control. Route both to the server and keep the two signing directories and PostgreSQL state across restarts. Two store addresses under one operator give the operator a view of both visits. An invitation can instead use one store each from two named operators. Each issues its own tickets.

For `lookup` or `relay`, the server starts and supervises coturn and writes its configuration. The relay uses the project's coturn build with a shared 32,000-byte-per-second limit for a grant's parallel allocations. Configure its advertised addresses with `COTURN_URLS`, a private server-side `COTURN_SECRET` and the certificate and key for any TURN-over-TLS address. The server source includes the package recipe and port settings. In a two-operator introduction, only the inviter’s operator can issue a relay grant for the guest’s seat. The private-room web client currently tries a direct connection.

## Join the directory

Set `P2PARTY_PEERS` to a comma-separated list of other operators’ HTTPS origins. On startup and hourly, your instance checks their signed entries and the origins they advertise. It republishes the peers it could verify. Each instance keeps its own database and signing key. A signature binds the advertised roles to that key and origin. Two different keys do not establish who administers the machines.

## Use your operator in a room

For a named room, open **Settings** and set **Signaling Server URL** to your WebSocket address, for example `wss://rooms.example.org/ws`. The [two-browser example](/developers/#send-a-message-between-two-browsers) accepts a server address through `?server=`.

For a member-kept room, open **Privacy settings** from **Create a room** and expand **Introduction operators**. Enter the names and HTTPS directory origins, then choose **Check and use both operators**. Your browser checks the signed names once during selection and remembers your choice. Guests receive the names and addresses in the invitation. On first use they see both before tapping **Join**. Reopening an invitation with the same accepted operators can start automatically.
