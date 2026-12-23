Run one p2party server and choose which connections it handles. A member-kept room uses browsers for its member list, chat and files. An operator can help those browsers find each other. Anyone can run the same program and publish their own address in its signed directory.

## Start a server

The following example uses server version {{signaling.server}} and the signaling role, which holds rooms’ ways in through a signaling server: words and a PIN, and a room link’s backup way in. Use Bun 1.4.5 or newer, PostgreSQL 14 or newer, an HTTPS origin you control and a TLS front end that supports WebSocket upgrades. The source and release tags are in the [p2party server repository](https://github.com/p2party/p2party-server).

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
- `DOOR_TAG_SECRET` is at least 32 random bytes on one line, the same on every worker and host that shares the database. The signaling role refuses to start without it.
- `P2PARTY_STATE_DIR` is an absolute path owned by the server process. Back up the operator signing key there. Keeping the key lets visitors recognize the same operator after a restart.

## Choose the roles

| Role        | What it does                                                                                                                                                                      | What its operator can see                                                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signal`    | Holds a room’s ways in, for words and a PIN and for a link’s backup, and relays the encrypted handshake between the member holding one and each arrival. It keeps no member list. | The IP addresses and times of a member holding a way in and of each arrival, whether the words were right, and the size and timing of the relayed frames. |
| `introduce` | Books short visits for encrypted introductions. Also serves the hosted offline text and deletion feeds.                                                                           | Visitor IPs, times and record sizes. A booking can link a guest to a host. Deletion links the requesting IP to a copy.                                    |
| `lookup`    | Answers STUN so a browser can learn its public IP and port.                                                                                                                       | The source address, port and time of a lookup.                                                                                                            |
| `relay`     | Issues limited TURN credentials and forwards encrypted packets when browsers need a relay.                                                                                        | The addresses at the relay, grant identity or seat, timing and traffic volume.                                                                            |
| `ledger`    | Serves testnet transactions and public ledger data.                                                                                                                               | Requests sent to that operator, and the transactions and proofs published on the ledger.                                                                  |

For `introduce`, set `RENDEZVOUS_ORIGINS` to two distinct HTTPS store origins you control. Route both to the server and keep the two signing directories and PostgreSQL state across restarts. Two store addresses under one operator give the operator a view of both visits. An invitation can instead use one store each from two named operators. Each issues its own tickets.

The source build also serves a public offline text feed on each introduction host. The web client uses these feeds only for its configured hosted rooms. Each feed has limits of 128 MiB and 16,384 records. The operator can link the requesting IP address to a deleted copy. Keep request and body logging off. The first host can relay optional Web Push alerts when configured. [Storage limits and Web Push setup](https://github.com/p2party/p2party-server/blob/master/deploy/rendezvous/README.md#offline-room-text)

For `lookup` or `relay`, the server starts and supervises coturn and writes its configuration. The relay uses the project's coturn build with a shared 32,000-byte-per-second limit for a grant's parallel allocations. Configure its advertised addresses with `COTURN_URLS`, a private server-side `COTURN_SECRET` and the certificate and key for any TURN-over-TLS address. Every process that advertises the relay needs `P2PARTY_RELAY_ADDRESSES`, the relay’s public IP addresses, one to four, comma-separated; it publishes them in its signed entry, so a member’s browser can close a link that may not use a relay when that link reaches one of them. Since server 0.12.2 the relay counts every grant against the client’s address, 4 an hour for an IPv4 address or IPv6 /64 and 8 for its /24 or /48, in its own memory only, so it must see that address. Have your TLS front end overwrite `X-Real-IP` with the connection’s address, and set `TRUST_LOCAL_PROXY=true` when the front end runs on the same machine, or list its IP address in `TRUSTED_PROXY_ADDRESSES` when it runs on another. Otherwise every visitor shares the front end’s budget. The server source includes the package recipe and port settings. In a two-operator introduction, only the inviter’s operator can issue a relay grant for the guest’s seat. The private-room web client currently tries a direct connection.

## TLS on our servers and yours

Our hosted signaling server and introduction stores require TLS 1.3, prefer X25519MLKEM768 and also accept X25519. A classical connection has no post-quantum key exchange at this layer. Their certificates are classical ECDSA P-384. [Public TLS in the server’s deployment guide](https://github.com/p2party/p2party-server/blob/master/deploy/README.md#public-tls)

A server you run keeps whatever its own TLS front end allows. The deployment template defaults to the stricter hybrid-only policy below; production explicitly sets `tls_require_post_quantum_key_exchange: false`. Use `tools/check-public-tls.sh fallback <host>` for that compatibility profile, not `strict`.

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

**Offline text in this build.** PostgreSQL keeps each encrypted record, a duplicate check, host, position and expiry separately from the short introduction windows below. Reading a batch alone leaves the records in place. After verifying and processing a text, the recipient sends a deletion proof to both validators. The sender also requests deletion on receiving a live delivery receipt. Neither proof carries names, participant identities or a room identifier.

Each reachable validator removes the encrypted body immediately on accepting a valid proof. A small marker prevents replay until the original expiry, 24 hours after acceptance of the copy. The marker contains no message body and does not count against the live storage limits. Requests to unavailable validators can be retried. Expired copies disappear from reads and are removed by cleanup. Anyone can save ciphertext from the public feed. Backups and write-ahead logs may retain it after deletion.

Volunteers clear matching copies on the next sync with the public deletion feed or at expiry. Each page carries up to 512 entries, each an 8-byte cursor and 32-byte commitment. At the maximum of 384 accepted uploads per minute for a full day, clearing all of them would produce 552,960 markers, about 21.1 MiB per host before HTTP overhead.

The push relay keeps its keys in the operator’s private environment file and puts the subscription address in an encrypted ticket that expires after 48 hours. It keeps no database of subscriptions.

These are the defaults in the server {{signaling.server}} source and its deployment templates. Check the version and configuration on your own instance. Database backups, migration snapshots and external log collectors follow your retention policy.

| Record                  | Default retention                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sponsored introduction  | PostgreSQL holds the booking, seat and ticket digests, timing and allowances. The two seats belong to one booking. An unused seat lasts three minutes and an activated seat lasts one minute. Finishing a group opening deletes its seats and tickets immediately. The booking becomes eligible for deletion seven minutes after creation once both seats are inactive.                                                                    |
| Paid introduction       | The quoted amount and payment destination are kept for late collection and payment history. Paid checkouts have no automatic deletion deadline.                                                                                                                                                                                                                                                                                            |
| Encrypted store records | The default compact store keeps 128 seconds of readable windows and checks expiry every second. It keeps the latest signed checkpoint so it can continue the chain after a restart.                                                                                                                                                                                                                                                        |
| TURN grant              | PostgreSQL records the puzzle digest, return-key digest and timestamps. Anonymous grants expire after 15 minutes. A named grant includes an account digest and counts toward its limit for an hour from issue, including after return. Expired credential files have a further 60-second grace period before the next minute sweep.                                                                                                        |
| Way in at signaling     | Only in UNLOGGED PostgreSQL tables, which no replica, WAL archive or base backup holds and crash recovery empties; dumps must pass `--no-unlogged-table-data`. A way in is filed under a keyed tag of the room’s locator that changes every UTC midnight, and an earlier day’s rows are removed a minute after midnight. A knock lasts at most 60 seconds, as does a frame queued for another host. Someone who was let in is in no table. |

Sponsored bookings and expired relay grants are collected at startup and once a minute, up to 1,024 eligible records of each kind per sweep. A backlog can take more than one sweep. Earlier server versions kept ordinary sponsored booking rows after the seats expired.

The introduction proxy sees the visitor’s address as it handles the request. Its supplied Caddy site has access logging disabled. Caddy removes request URLs, headers and the client-IP field from its upstream error output and masks remote addresses to IPv4 /24 or IPv6 /48. The signaling site writes a separate access log with the same filtering. Its default 100 MB rotation keeps up to five rotated files for 14 days. The current file rolls by size and may cover a longer period.

Coturn session logging is disabled. The deployment templates retain archived service journals for seven days, with up to another day in the active journal. [Server retention rules and configuration](https://github.com/p2party/p2party-server/blob/ae9e6ff8da9a1d8527e115d0cddff33027c6b3b9/deploy/rendezvous/README.md#what-this-operator-records)

## Join the directory

Set `P2PARTY_PEERS` to a comma-separated list of other operators’ HTTPS origins. On startup and hourly, your instance checks their signed entries and the origins they advertise. It republishes the peers it could verify. Each instance keeps its own database and signing key. A signature binds the advertised roles to that key and origin. Two different keys do not establish who administers the machines.

## Use your operator in a room

The website’s words and PIN, and a link’s backup way in, use the signaling servers in the signed directory that ships with it, so it reaches only the servers listed there; a build of the site names others with `VITE_SERVER_DIRECTORY`. A link’s backup way in is at a signaling server listed under the same operator key as the introduction stores the link names. The [two-browser example](/developers/#send-a-message-between-two-browsers) takes your server through `?server=` and the operator key it signs with through `&key=`.

For a member-kept room, open **Settings → Advanced** and fill in **Introduction operators**. Enter the names and HTTPS directory origins, then choose **Check and use both operators**. Your browser checks the signed names once during selection and remembers your choice. Guests receive the names and addresses in the invitation. On first use they see both before tapping **Join**. After a successful join, reopening that same invitation with the accepted operators can start automatically. A new invitation asks again.

To offer address lookup, enable the `lookup` role. Member-kept rooms prefer a separate lookup operator. An introduction operator can also publish its lookup in the signed entry for its HTTPS origin. A browser may use the disclosed lookup once it has used that operator for this introduction, or has knocked at or kept a room's door at that operator's signaling server. Members who bypass the operator skip its lookup. The browser may contact it even when both devices use the same Wi-Fi. With no eligible service, the browsers try without lookup and some networks cannot connect.
