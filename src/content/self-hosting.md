Run one p2party server and choose which connections it handles. A member-kept room uses browsers for its member list, chat and files. An operator can help those browsers find each other. Anyone can run the same program and publish their own address in its signed directory.

## Start a server

The following example uses server version 0.12.1 and the signaling role for named rooms. Use Bun 1.4.5 or newer, PostgreSQL 14 or newer, an HTTPS origin you control and a TLS front end that supports WebSocket upgrades. The source and release tags are in the [p2party server repository](https://github.com/p2party/p2party-server).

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

| Role        | What it does                                                                                                                           | What its operator can see                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `signal`    | Keeps the member list for named rooms and exchanges connection details.                                                                | The accounts, room identifiers, IP addresses and connection times of browsers that register there.                           |
| `introduce` | Books short visits to stores that carry encrypted introductions between browsers. Sponsored introductions can run with the ledger off. | Visitor IPs and times. The booking can link a guest to their host. Browsers keep the signed membership list, chat and files. |
| `lookup`    | Answers STUN so a browser can learn its public IP and port.                                                                            | The source address, port and time of a lookup.                                                                               |
| `relay`     | Issues limited TURN credentials and forwards encrypted packets when browsers need a relay.                                             | The addresses at the relay, grant identity or seat, timing and traffic volume.                                               |
| `ledger`    | Serves Hazel transactions and public ledger data.                                                                                      | Requests sent to that operator, and the transactions and proofs published on the ledger.                                     |

For `introduce`, set `RENDEZVOUS_ORIGINS` to two distinct HTTPS store origins you control. Route both to the server and keep the two signing directories and PostgreSQL state across restarts. Two store addresses under one operator give the operator a view of both visits. An invitation can instead use one store each from two named operators. Each issues its own tickets.

For `lookup` or `relay`, the server starts and supervises coturn and writes its configuration. The relay uses the project's coturn build with a shared 32,000-byte-per-second limit for a grant's parallel allocations. Configure its advertised addresses with `COTURN_URLS`, a private server-side `COTURN_SECRET` and the certificate and key for any TURN-over-TLS address. The server source includes the package recipe and port settings. In a two-operator introduction, only the inviter’s operator can issue a relay grant for the guest’s seat. The private-room web client currently tries a direct connection.

## TLS on our servers and yours

Since server 0.12.1, our hosted signaling server and introduction stores accept TLS 1.3 only and one key exchange, the post-quantum hybrid X25519MLKEM768. A client that offers only classical X25519, or only TLS 1.2, is refused. Their certificates are ECDSA P-384 from Let’s Encrypt. P-384 and not Ed25519: Chromium, Firefox and WebKit each refused a site with an Ed25519 certificate, and Let’s Encrypt issues ECDSA P-256 and P-384 and RSA certificates only. [Field note](/blog/post-quantum-tls-on-our-servers/) · [Public TLS in the server’s deployment guide](https://github.com/p2party/p2party-server/blob/v0.12.1/deploy/README.md#public-tls)

A server you run keeps whatever its own TLS front end allows. To serve the same policy with Caddy, which our hosts pin at 2.11.9, set the key type once and import one policy in each site:

```caddyfile
{
	key_type p384
}

(strict_tls) {
	tls {
		protocols tls1.3
		curves x25519mlkem768
	}
}

rooms.example.org {
	import strict_tls
	reverse_proxy 127.0.0.1:5910
}
```

Caddy keeps a certificate it already holds across a reload or restart and requests the new key type at its next renewal. Before you require the hybrid, check what your visitors and your own tools run. Current browsers, Bun, Node 24.8 or later built on OpenSSL 3.5, Go 1.24 or later, and curl on OpenSSL 3.5 or later offer it. Node 22 and older, tools on OpenSSL 3.0 such as Ubuntu 24.04’s curl and Python, and macOS’s own curl do not, and cannot connect. Our deployment’s health checks moved from Ansible’s `uri` to Bun for that reason. Listing `curves x25519mlkem768 x25519` instead also accepts classical X25519, still over TLS 1.3 only. The server’s `tools/check-public-tls.sh strict <host>` checks a site from a machine with OpenSSL 3.5: the chain, the key exchanges accepted and refused, TLS 1.2 refused and the certificate key. [Caddy, `tls` directive](https://caddyserver.com/docs/caddyfile/directives/tls) · [The check](https://github.com/p2party/p2party-server/blob/v0.12.1/tools/check-public-tls.sh)

For TURN over TLS, the server writes `no-tlsv1_2` into coturn’s configuration, so the relay accepts TLS 1.3 only. It names no curve, so coturn uses OpenSSL’s default: on OpenSSL 3.0, which Ubuntu 24.04 ships, classical X25519; on OpenSSL 3.5, which Ubuntu 26.04 ships, the hybrid first and X25519 for clients without it. Our relay still runs Ubuntu 24.04. Whether browsers offer the hybrid to a TURN server has not been established, so the relay does not require it.

## What stays on disk

These are the defaults in the server 0.12.1 source and its deployment templates. Check the version and configuration on your own instance. Database backups, migration snapshots and external log collectors follow your retention policy.

| Record                  | Default retention                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sponsored introduction  | PostgreSQL holds the booking, seat and ticket digests, timing and allowances. The two seats belong to one booking. An unused seat lasts three minutes and an activated seat lasts one minute. Finishing a group opening deletes its seats and tickets immediately. The booking becomes eligible for deletion seven minutes after creation once both seats are inactive. |
| Paid introduction       | The quoted amount and payment destination are kept for late collection and payment history. Paid checkouts have no automatic deletion deadline.                                                                                                                                                                                                                         |
| Encrypted store records | The default compact store keeps 128 seconds of readable windows and checks expiry every second. It keeps the latest signed checkpoint so it can continue the chain after a restart.                                                                                                                                                                                     |
| TURN grant              | PostgreSQL records the puzzle digest, return-key digest and timestamps. Anonymous grants expire after 15 minutes. A named grant includes an account digest and counts toward its limit for an hour from issue, including after return. Expired credential files have a further 60-second grace period before the next minute sweep.                                     |
| Named room              | By default the server retains offline identities and their room memberships for 90 days since last activity and an empty room for 24 hours. An acknowledged cross-worker signaling frame is deleted. An undelivered frame expires after two minutes and is collected in batches every 30 seconds.                                                                       |

Sponsored bookings and expired relay grants are collected at startup and once a minute, up to 1,024 eligible records of each kind per sweep. A backlog can take more than one sweep. Earlier server versions kept ordinary sponsored booking rows after the seats expired.

The introduction proxy sees the visitor’s address as it handles the request. Its supplied Caddy site has access logging disabled. Caddy removes request URLs, headers and the client-IP field from its upstream error output and masks remote addresses to IPv4 /24 or IPv6 /48. The named signaling site writes a separate access log with the same filtering. Its default 100 MB rotation keeps up to five rotated files for 14 days. The current file rolls by size and may cover a longer period.

Coturn session logging is disabled. The deployment templates retain archived service journals for seven days, with up to another day in the active journal. [Server retention rules and configuration](https://github.com/p2party/p2party-server/blob/ae9e6ff8da9a1d8527e115d0cddff33027c6b3b9/deploy/rendezvous/README.md#what-this-operator-records)

## Join the directory

Set `P2PARTY_PEERS` to a comma-separated list of other operators’ HTTPS origins. On startup and hourly, your instance checks their signed entries and the origins they advertise. It republishes the peers it could verify. Each instance keeps its own database and signing key. A signature binds the advertised roles to that key and origin. Two different keys do not establish who administers the machines.

## Use your operator in a room

For a named room, open **Settings → Advanced** and set **Signaling server URL** to your WebSocket address, for example `wss://rooms.example.org/ws`. The [two-browser example](/developers/#send-a-message-between-two-browsers) accepts a server address through `?server=`.

For a member-kept room, open **Settings → Advanced** and fill in **Introduction operators**. Enter the names and HTTPS directory origins, then choose **Check and use both operators**. Your browser checks the signed names once during selection and remembers your choice. Guests receive the names and addresses in the invitation. On first use they see both before tapping **Join**. After a successful join, reopening that same invitation with the accepted operators can start automatically. A new invitation asks again.

To offer address lookup, enable the `lookup` role. Member-kept rooms prefer a separate lookup operator. An introduction operator can also publish its lookup in the signed entry for its HTTPS origin. A browser may use the disclosed lookup once it has used that operator for this introduction. Members who bypass the operator skip its lookup. The browser may contact it even when both devices use the same Wi-Fi. With no eligible service, the browsers try without lookup and some networks cannot connect.
