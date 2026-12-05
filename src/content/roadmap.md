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

Each room result was measured on local services or in a lab, and the room page was checked on local services with scripted browsers. One phone has been tested on mobile data, on 5 December, before the room page changed: it joined a peer-hosted room in 5 of 8 attempts, in 14.6 to 26.5 seconds, and a words-and-PIN room in 4 of 4, in about 2 seconds or less. [Field note](/blog/a-phone-on-5g/)

## Now: one room

**Planned, not shipped.** This is the work in progress. [The plan, explained](/blog/one-room-fewer-words/#the-direction-one-room-with-an-optional-door)

- **One kind of room, kept by its members.** Today’s peer-hosted room will become the only room: a certified member list, seats that pause when a member’s link is seen to drop, envelopes sealed per recipient, recovery through members and a send window. The room will move from the website into the SDK.
- **A way in through the server for members whose private entry fails.** The phone test is the reason: on mobile data the private entry failed in 3 of 8 attempts and took 14.6 to 26.5 seconds when it worked. A member whose introduction fails will enter the same room through the signaling server automatically, by a door derived from the link’s secret, with connection candidates exchanged as they are found and a capped relay. Until then, a failed join offers a separate words-and-PIN room.
- **An optional words-and-PIN door, off by default.** One switch at Create will turn it on. One member will hold the door on a signaling server. A newcomer who types the words and PIN will knock there, and the members will admit them. The server will see the door holder and the people who use that door, never the member list.
- **Signaling protocol 8.** The server will keep only the door holder’s connection, and the door’s state will sit in database tables that skip the write-ahead log and backups. Today’s words-and-PIN rooms and peer-hosted groups will retire, with no compatibility path.
- **One reader per ciphertext.** Every encrypted byte will be readable by exactly one recipient. Today a peer-hosted room seals a text’s body once and gives each recipient its own key to that body.
- **Verification.** Check what each operator sees through each door. Test every room change on a real phone on mobile data before it ships. Then test two phones on different mobile networks and a laptop on home Wi-Fi.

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
