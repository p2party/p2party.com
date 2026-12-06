Direction, not a schedule: nothing here is promised by a date. Anything not yet built is marked as planned. Today the web client runs SDK **{{sdk.version}}**, signaling server **{{signaling.server}}** with signaling **v{{signaling.protocol}}**, and peer protocol **v{{sdk.messageProtocol}}**. [How rooms work today](/protocol/) · [Changelog](/changelog/)

## Shipped in December

**A fresh post-quantum key for every message (SDK 0.22, 4 December).** In a words-and-PIN room, each browser keeps a small pool of single-use ML-KEM-1024 and HQC-5 key pairs for each peer. A message takes one and no longer waits for a three-step exchange. [Field note](/blog/fresh-post-quantum-key-every-message/)

**End-to-end envelopes for peer-hosted rooms (SDK 0.22, 4 December).** Each message is sealed for each recipient under a fresh X25519, ML-KEM-1024 and HQC-5 prekey. A member who forwards a message cannot read it unless it is also a recipient. Before this release, the forwarding member decrypted it. [Field note](/blog/the-forwarder-was-reading/)

**Constant-time HQC-5, about 20 times faster (SDK 0.23, 4 December).** One replaced function multiplies whole 64-bit words, with no branch or memory address that depends on secret data. HQC-5 became about 20 times faster under Bun and 29 times faster in Chromium. On local services a group text now arrives in 25 to 60 ms. [Field note](/blog/faster-hqc-in-constant-time/)

**One room interface (4 December).** **Create a room** makes a peer-hosted room in one step and shows 39 words instead of 167. **Join a room** takes a link, or two words and a PIN. [Field note](/blog/one-room-fewer-words/)

**Signaling server 0.12 (5 December).** Three processes on the hosted machine accept 6,000 connections instead of 1,700. In a lab run, all 28,000 people in a reconnect storm got back in within 9.2 seconds. [Field note](/blog/how-many-people-one-server-holds/)

**The room has a page of its own (5 December).** A room made with **Create a room** used to open in a dialog over the home page. It now opens on the room page that words-and-PIN rooms use, with the same header, menu, messages and composer. A room link opens that page. A join that fails is tried once more by itself, then offers **Try again**, and says what went wrong in one plain sentence. [Field note](/blog/a-phone-on-5g/)

**A join that breaks at the last step returns to its seat (5 December).** A room used to add a guest in one step. If the connection dropped after the room had added the guest and before the guest learned it, a room of two could admit nobody again. An addition now only reserves a seat, and the guest takes it by proving it learned of the addition. A guest keeps one identity for one invitation, so a second try returns to that seat. A seat nobody takes counts toward no majority and is retired after 15 minutes. Room links made before this change are retired. Checked on local services with scripted browsers, not on a phone. [Field note](/blog/added-is-not-seated/)

**The same files until Join (5 December).** Every visit to the room page now fetches the code of a room kept by its members, so until **Join** a room link asks this website for the same files as any other visit to that page, about 86 KB more with Brotli. After **Join** each kind of room fetches code the other does not, and the privacy policy now says so. Measured in Chromium and WebKit on local services. [Field note](/blog/what-the-files-tell-the-website/)

**Post-quantum key exchange required on our servers (server 0.12.1, 5 December).** Our signaling server and introduction stores accept only TLS 1.3 with the X25519MLKEM768 hybrid, so recorded traffic also depends on ML-KEM-768, a NIST post-quantum standard. We made the change after the NSA urged an immediate transition to post-quantum cryptography and after two joint statements, of 2 and 5 December. Their certificates are ECDSA P-384, because Chromium, Firefox and WebKit each refused an Ed25519 certificate. Node 22 and older can no longer connect. Checked on the live servers after the deploy. [Field note](/blog/post-quantum-tls-on-our-servers/)

**Relay grants counted by address (server 0.12.2, 6 December).** An account is a signing key and a fresh key is free, so thirteen keys from one address could take all 50 of our relay’s grants. Every grant now also counts against the address that asks for it: 4 an hour for an IPv4 address or IPv6 /64, and 8 for its /24 or /48. The counts are kept only in the memory of the process that issues grants, and no grant record holds an address. People who share one carrier address share those grants. Checked on the live servers after the deploy with one grant, issued and returned. [Field note](/blog/counting-relay-grants-by-address/)

Each room result was measured on local services or in a lab, and the room page was checked on local services with scripted browsers. One phone has been tested on mobile data, on 5 December, before the room page changed: it joined a peer-hosted room in 5 of 8 attempts, in 14.6 to 26.5 seconds, and a words-and-PIN room in 4 of 4, in about 2 seconds or less. [Field note](/blog/a-phone-on-5g/)

## Now: one room

**Ready, not deployed.** Built, and tested on our own machines with scripted browsers on local services. It is not on p2party.com yet. [Field note](/blog/one-room-and-the-ways-into-it/) · [The plan, explained](/blog/one-room-fewer-words/#the-direction-one-room-with-an-optional-door)

- **One kind of room, kept by its members.** **Create a room** always makes it: a certified member list, seats that pause when a member’s link is seen to drop, recovery through members and a send window. The room now comes from the SDK’s `p2party/room` module, and the SDK’s main script keeps only the account and the purges: 54 KiB instead of 653 KiB. The words-and-PIN rooms our server kept, and their links, are retired with no compatibility path.
- **A backup way in for links.** If the private introduction has not connected within about 6 seconds, the browser also tries the link’s backup way in, at the signaling server of the operator that runs the link’s stores, and the first to admit it wins. With the stores blocked, a link took 2.3 seconds this way, with the signaling server and the stores run as two local servers under one operator key, as on p2party.com. A newcomer who came in this way and cannot connect directly may use that operator’s relay.
- **Joins by link inside the 6 seconds.** With SDK 0.24.0 a join through the introduction stores took 3.7 seconds on average on local services, against 7.0 with the release candidate before it, and in 5 of 5 joins the browser did not knock at the backup way, so our signaling server did not see the newcomer. Before, it knocked in 5 of 6. The room tells a newcomer it is in as soon as it has certified it, the newcomer’s admission work runs in a background worker, and each browser checks its own network candidates while the two browsers meet.
- **Relay addresses in the signed directory.** Each operator publishes its relay’s public IP addresses in its signed entry. Every link that may not use a relay must be direct: if the browser sees a relay at either end, or an address that an operator publishes as its relay’s, the room closes it.
- **Words and a PIN, off by default.** Only the person managing invitations can turn it on; anyone in the room can turn it off. A newcomer types the generated words and PIN and the members admit them. The server sees the member keeping the words available and the people who use them, never the member list.
- **Signaling protocol 8, server 0.13.0.** The server keeps only open doors and knocks, in database tables that skip the write-ahead log and backups, and no member list.
- **One reader per ciphertext.** Every text and file is sealed separately for each recipient, so no encrypted byte opens for two people. [Field note](/blog/one-reader-per-ciphertext/)

**Planned, not shipped.** What remains before it ships:

- **A phone on mobile data.** On 5 December the private entry failed in 3 of 8 attempts on a phone and took 14.6 to 26.5 seconds when it worked. Test every room change on a real phone on mobile data before it ships, then two phones on different mobile networks and a laptop on home Wi-Fi.
- **Our signed server directory.** List a signaling server under the key of the operator that runs the introduction stores, so the backup way finds one on p2party.com.
- **What each operator sees.** Run the doors and the introduction stores as two operators in the lab, on separate networks, and capture every packet.
- **Relays.** Let a relayed link last past its 15-minute grant. Later, limit on the relay server itself what each grant can reach, so that a member who runs its own end of a link through a relay cannot show another member’s address to the relay’s operator.

## Next milestones

Planned, in this order, after the one-room work:

1. **Blind introductions and strict rooms.** Split what an introduction operator learns: an Oblivious HTTP forwarder would let one operator see the address and another the request, and a mailbox would admit newcomers with Privacy Pass tokens. A member could also run the door. An optional strict room would borrow from Tor: each link would pass through two or three members or volunteers under layered encryption, with cover traffic, so peers and servers do not learn each other’s IP addresses.
2. **Swarm file sending.** The sender would give each chunk to one recipient, encrypted for that recipient alone. That recipient would check the chunk against the sender’s signed root, then encrypt it again for the next member. Each byte would leave the sender about once, and every ciphertext would still have one reader.
3. **Verifiable code delivery and deniable authentication.** Publish a signed, publicly logged list of every file the site serves, which the WEBCAT browser extension checks before any code runs. Inside a room, authenticate messages with keys only the members hold, so a saved transcript does not prove to outsiders who wrote it. [WEBCAT, Freedom of the Press Foundation](https://github.com/freedomofpress/webcat)

**Alongside them, for connections to our servers.** Planned, not shipped: post-quantum certificates once Let’s Encrypt issues them, which it aims to do from early February 2027; moving the relay host to Ubuntu 26.04, whose OpenSSL 3.5 lets TURN over TLS use the hybrid key exchange; and requiring TLS 1.3 at the website’s Cloudflare edge, a change that is written and not yet applied. [What stays classical](/blog/post-quantum-tls-on-our-servers/#what-stays-classical)

## Later

- **Room records spread across servers, BitTorrent-style.** Once independent operators exist, door records could live in a distributed hash table across server instances, so no operator holds every room. Its lookups would have to stay private.
- **Hazel stays a separate experiment.** Rooms do not depend on the ledger, and its test units have no value. Before any monetary launch: define the holder-privacy guarantee, obtain independent review, and publish the proposed issuance and governance rules. [What Hazel still needs](/protocol/#what-hazel-still-needs) · [Decisions before mainnet](/whitepaper/#decisions-before-mainnet) · [Hazel explorer](/explorer/testnet/)
- **Not yet placed in this order:** an independent security audit, formal models of the door and envelope protocols, a timing test of the HQC multiply on ARM phones, encryption of stored messages on the device, a certificate-checked HTTPS connection from the site’s storage to the CDN, and tests of the Android and iOS apps on physical devices.
