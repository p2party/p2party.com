{{part:service-status}}

This website runs @p2party/rooms {{sdk.version}} and connects to signaling server {{signaling.server}} using signaling protocol {{signaling.protocol}}.

Releases of the website, the SDK and the signaling server, newest first, in plain words. Each repository keeps the full list: [website](https://github.com/p2party/p2party.com/blob/master/CHANGELOG.md) · [SDK](https://github.com/p2party/p2party-js/blob/master/CHANGELOG.md) · [signaling server](https://github.com/p2party/p2party-server/blob/master/CHANGELOG.md). Earlier releases are listed there.

## December 30 · Choose how to leave a room

The website now uses the published [Rooms {{sdk.version}}]({{sdk.release}}) and Crypto 0.1.5 packages. Developers can install the same offline messaging APIs directly from npm.

If you’ve turned on **Remember rooms on this device** in a room with offline texts, choose **Save and close** to return within 24 hours. Anyone using your browser profile can resume. Saved rooms show how much time is left. Choose **Forget** to delete one saved room, or **Leave and clear** to delete the return key and local history as you leave.

Drafts stay in memory while you read another page on this site. Closing or reloading the tab discards them. Sending from an older page brings you back to the latest message. Delivery details show who confirmed receipt, whose copy is stored for pickup and who is still waiting. You can retry individual files if the room membership is unchanged.

The host can choose **Close invitations** to turn off the link and PIN and cancel a pending room code. Check the result for any entry method still open. Someone whose admission was already signed can still join.

Compare all eight verification words with the other person outside the room, using the QR code if you’re together. **I compared these words** records your check for this session. You can undo it at any time.

## December 24 · Keep your room open while you browse

Open the blog or protocol in the same tab and your room stays connected. Use Back or choose **Rooms** to return. If you’re waiting for the first guest, you’ll see the same invitation. Choose **Leave room** to leave and clear your local room history and return key.

In **Invite someone**, choose **Show QR code** to see the whole code and its white border without scrolling. Choose **Hide QR code** to return to the invitation.

Choose **Open another room** to keep a second room in its own tab. Each tab counts unread texts separately. Select the count in the conversation to jump to the first unread message. Reply or choose **Mark as read** to clear the count locally. Browsing away from the conversation stops your camera and microphone.

## December 23 · Offline texts, notifications and smaller QR codes

You can [send a text when everyone else is offline](/blog/when-everyone-else-is-offline/) after exchanging keys. On verified pickup, each reachable validator immediately deletes its encrypted copy. A live delivery receipt also triggers deletion from the sender’s side. Unreachable hosts can receive retries or let the copy expire after 24 hours. A small marker without the message body prevents replay until the original expiry.

The shared operator sees IP addresses, timing and unpadded sizes. It can link the requesting IP to a deleted copy. You can volunteer to relay copies or choose **Remember rooms on this device** to return after closing a tab. Both choices start off. Volunteer copies clear on the next public sync after deletion or at expiry.

Background tabs count unread texts. Optional Web Push needs a configured relay and reveals the receiving subscription to it. The [room guide](/protocol/#offline-texts-and-alerts) explains what each setting changes.

[Six room invitations](/blog/a-smaller-room-qr/) shrank from 816 to 400 characters apiece. The updated reader also opens old links. Manual exchange uses smaller frames that take more scans.

## December 10 · Rooms 0.1.9 file receipts and recovery

A file receipt now follows successful completion of the receiving app's `onFile` callback. Whether that callback keeps a readable copy remains the app's responsibility. Interrupted file transfers also resume more safely.

## December 10 · One room page, with privacy you can check

Creating, joining and using a room all happen at `/r/`; the separate `/rooms/` page is gone. Shared room links now start with `/r/#invite=…`. The signed invitation is unchanged, and the part after `#` stays in the browser.

Open **Server** in a room's sidebar to see which services its settings use and what they can observe. The fingerprint button beside another member shows eight words to compare aloud: matching words check that you have the same identity keys for each other. Neither feature adds a step to joining or chatting.

The saved offline client can exchange room codes and replies through animated QR codes, with copy and paste still available. Live messages still need a shared network that allows the devices to connect, such as a Wi-Fi hotspot; internet access is not required for that manual flow.

The installed app keeps the room page and its code for offline opening, replacing those copies when a new build arrives. Wallet data, room addresses and conversations are not cached by the service worker. Page, sidebar, input and install-banner backgrounds now share pure white or black, according to the theme.

## December 9 · Returning after the host refreshes

If the host refreshes, guests can find the returning host even when they had no direct connection to one another. A second refresh during recovery keeps the same seat. Clearing room permissions still prevents an automatic return.

Live audio and video sent over the encrypted data channel no longer wait on padding. The contents remain encrypted, but packet sizes and timing are visible. Text and files still use padded cells. Your listening choices survive a brief disconnect, and a slow file recipient no longer makes every other recipient wait to start.

## December 8 · Incoming room calls

Choose **Watch** or **Listen** to receive a peer’s camera or microphone while keeping yours off. [How incoming room calls work](/blog/watch-a-room-call/)

On phones, **Watch** and **Listen** sit together with camera and speaker icons. A filled button shows which stream you have selected. In chat, Return adds a new line and Send posts the draft. Longer drafts expand above the keyboard and scroll inside the text box. When you are hosting alone, the header reads **You are the host**.

## December 8 · Room addresses and manual entry

The room header, sidebar and mobile menu follow the device’s light or dark theme. On the room entry page, Create comes first and the room words and PIN are directly below it. An invitation link opens its own join screen. Each active room has an address, including rooms opened by words. While a reusable invitation is available you can copy the address bar to invite someone. After revocation, the address identifies the room only in its original tab.

## December 8 · Room calls and guest reconnection

## 8 December · Joining a room

Open **Rooms** from the homepage to create a room or join with its words and PIN. The host can see both beside the invitation. In this release, navigating away in the same tab left the room and told the other members. This changed on December 24. A reusable link stays in the guest’s address bar while joining. The signaling and introduction servers prefer hybrid TLS 1.3 and now also accept X25519. This allows browsers that previously reported a TLS mismatch to reach the room services.

You can turn on your microphone or camera inside a room, see yourself and check how many peers report playback. Silence a participant or the entire room on your device. A guest who reloads can try the named signaling server early. See the [iPhone call and reconnection measurements](/blog/a-room-call-from-cellular-to-wifi/).

A host returning to a two-person room now uses the invitation ticket for its current connection. First message delivery after host reload took 2.24–3.43 seconds across Chromium, WebKit and Firefox with public signaling servers. [Host reload measurements](/blog/a-room-call-from-cellular-to-wifi/#when-the-host-reloads)

Adaptive call quality gives speech priority on a congested connection. Compatible peers use Opus and VP8 with a separate encryption key for each recipient. In rooms 0.1.8, forwarded calls remain encrypted but are not padded. You can turn off adaptive call quality in settings for rooms you open next.

The call gallery scrolls when the tiles outgrow the room. Open the whole gallery in full screen, or minimize it to chat while the microphone, camera and incoming audio keep running. Restore returns to the same call.

## December 7 · The site uses the published SDK packages

Rooms and account recovery now use the scoped SDK packages. The wallet uses the same wallet and ledger-client packages available to other applications. Each SDK package has its own version and release checksum. [The packages are on npm](/blog/the-packages-are-on-npm/) · [Developer guide](/developers/)

Received files now stay readable after a transfer finishes. Previously, a file could appear in the conversation and its download could still be canceled when the temporary copy was removed.

Room notifications appear one at a time and leave the conversation in place. Ordinary notices disappear after eight seconds, or you can dismiss them. If you become the host, you’ll see “Hosting transferred automatically to you.”

## December 6 · The ledger experiment is called the testnet

We no longer call the ledger experiment Hazel. The site, the wallet and the explorer now call it the testnet. Nothing else about it changes: its history, wallet backups and payment requests work as before, and links to its sections still land in the same places. A few wallet error messages still use the old name. [Explore the testnet](/explorer/testnet/)

## December 6 · The words fold away

In a room, the words and PIN now fold into one line that says whether they work: on, off, waiting for members, or stopped working. Tap it to see the words, the PIN and the switch; the messages keep the height. **Join room** now waits until the page is ready, so a press as the page opens no longer reloads it and loses what was typed. [What one computer could not show us](/blog/what-one-computer-could-not-show-us/)

## December 6 · One room

There is now one kind of room, kept by its members, and no server holds its member list. **Create a room** always makes it. People join in three ways. A link brings them in privately through two introduction stores, and if that has not connected within about 6 seconds, the browser also tries the link’s backup way in, at our signaling server; the first to let them in wins. A switch at Create, off by default, lets people join with generated words and a PIN, and says “Our server will see you and anyone who joins that way.” Anyone in the room can turn it off. Every text and file is now sealed separately for each recipient. The words-and-PIN rooms our server kept are retired: their links show a notice and make no request, their saved keys are removed, and a browser that had saved such rooms says so once on **Your rooms**. Room links made before this release, and a tab reloaded out of such a room, show the same notice. A reload in the middle of joining by words comes back as the same person, and joining another room while in one asks first, then tells the others you left. **Purge all data** closes an open room first, then deletes the rooms this browser kept and the files it received. On local services a link joined in 3.7 seconds on average through the stores, and in five of five such joins the browser never knocked at our signaling server; with the stores blocked, a link joined in 2.3 seconds through the backup way, words and a PIN in 1.1 seconds, and a reload was back in its seat in 1.3 to 1.6 seconds. Deployed on 6 December, with signaling server 0.13.0 and the introduction stores moved to the same release. On the live site straight after, an iPhone on mobile data joined a computer’s room by its link 3 times in 3, in 5.4 to 7.0 seconds from **Join**; texts and files arrived both ways in under a second, a reload on the phone was back in the room in about a second, and a room made on the phone was joined from the computer. [One room, and the ways into it](/blog/one-room-and-the-ways-into-it/) · [One reader per ciphertext](/blog/one-reader-per-ciphertext/)

SDK 0.24.1: a phone on mobile data can now reach a computer behind a home router after joining by words and a PIN, or by a link’s backup way in. The phone test above found it: joining by words and a PIN failed 4 times in 4, because the browsers of such a room asked no address lookup at all, so on those networks they never connected. Now a browser that knocked at the room’s door, or keeps it, may use the address lookup of the operator it reached there, when that is the lookup you agreed to. The lookup sees your public address, which a proxy or a VPN can make different from the one our signaling server saw.

The libraries and build tools the website is made with are updated to their latest releases. The rooms work as before. An animation library the site no longer used is removed, and the tool that builds the apps now unpacks its templates with a version of `tar` that has two security fixes it was missing.

The Android and iOS apps are built on Capacitor 9, the latest release of the framework that wraps the website as an app. The iPhone app now starts the way Apple's current apps do, through SwiftUI, and both apps build again: a check that refuses an out-of-date copy of the website had been refusing every copy since 4 December. Neither app is published yet.

## December 6 · Relay grants counted by address

Signaling server 0.12.2 limits how many relay grants one network can take. An account is a signing key and a fresh key costs nothing, so anyone could take all 50 of our relay’s grants with thirteen keys from one address. Now every grant also counts against the address that asks for it: 4 an hour for an IPv4 address or IPv6 /64, and 8 for its /24 or /48, however many accounts ask. The counts are kept only in the memory of the process that issues grants, and no grant record holds an address. People who share one carrier address on mobile data share those grants; most joins need no relay. A reload of our proxy’s configuration now closes open connections to the signaling server ten minutes later instead of at once. The signaling protocol is unchanged, so browsers needed no update. [Counting relay grants by address](/blog/counting-relay-grants-by-address/)

## December 6 · The room's cat stays still

The cat behind a room's messages no longer moves or flickers when a line is added to the message box or a notice comes and goes. It now sits behind the whole room.

## December 5 · Post-quantum key exchange required on our servers

Signaling server 0.12.1 makes our signaling server and both introduction stores accept only TLS 1.3 with the post-quantum hybrid key exchange X25519MLKEM768. A client that offers only classical X25519, or only TLS 1.2, is refused, so recorded traffic to our servers also depends on ML-KEM-768, a NIST post-quantum standard. We made the change in response to the NSA’s call for an immediate transition to post-quantum cryptography and two joint statements, of 2 and 5 December. [Why now](/blog/post-quantum-tls-on-our-servers/#why-now) Their certificates are now ECDSA P-384. Ed25519 was asked for, but Chromium, Firefox and WebKit each refused a site with an Ed25519 certificate. The certificates stay classical until Let’s Encrypt issues post-quantum ones. Current browsers, Bun and Node 24.8 or later built on OpenSSL 3.5 connect. Node 22 and older and tools on OpenSSL 3.0 cannot. TURN over TLS now accepts TLS 1.3 only, still with classical X25519. The website’s own TLS at Cloudflare has not changed. The signaling protocol is unchanged, so browsers needed no update. [Post-quantum TLS on our servers](/blog/post-quantum-tls-on-our-servers/)

## December 5 · A join that breaks at the last step returns to its seat

A room cannot know that a guest received its admission. Until now, a connection that dropped at that moment left a room of two with a member that did not know it was one, and the room could admit nobody else. Now an addition only reserves a seat. The guest becomes a member when it proves it learned of the addition, and until then it votes on nothing and is in nobody’s way. A second try, **Try again** and a reload within 15 minutes come back as the same identity, to the same seat. Rooms and links made before this release are retired. Until you tap **Join**, opening a room link now asks the website for the same files as any other visit to the room page, at a cost of about 86 KB. After **Join** each kind of room fetches code the other does not, and talks to different servers, as the privacy policy says. [What the files tell the website](/blog/what-the-files-tell-the-website/) A room you have open is listed first on **Your rooms**. Not tested on a phone yet. [Added is not seated](/blog/added-is-not-seated/)

## December 5 · The room has a page of its own

**Create a room** now opens your room on the room page, where a words-and-PIN room already opened, with the same header, menu, messages and composer. Until today it opened in a dialog over the home page. A room link opens that page too and leaves the address bar at once. Links copied earlier still work. A join that fails is tried once more by itself, then offers **Try again**. The page says what went wrong in one plain sentence and keeps the technical detail in the connection report you can copy. On a phone on mobile data, before this change, a room made with **Create a room** connected in 5 of 8 attempts and a words-and-PIN room in 4 of 4. This change does not make an introduction faster, and one failure is not fixed: a connection that drops just after the host has added a guest. [A phone on 5G](/blog/a-phone-on-5g/#one-failure-the-retry-does-not-fix)

## December 5 · Navigation, roadmap and protocol brought up to date

The navbar now reads Protocol, Roadmap, Blog and Rooms. The whitepaper and the explorer, which belong to the testnet ledger experiment, moved to the footer. The [roadmap](/roadmap/) lists what shipped in December, the one-room work under way and what comes after it, in order, with planned work marked as planned. The [protocol page](/protocol/) describes the rooms that run on SDK 0.23.0 and signaling server 0.12.0, what each server keeps and what is coming. [Who sees what](/protocol/#what-others-can-observe)

## December 5 · One signaling host holds 6,000 connections

Signaling server 0.12.0 runs three processes on the hosted machine, each allowed 2,000 connections, where one process took 1,700 before. Each process checks logins on one shared libsodium instance. Bun’s native Ed25519 verifier accepted a forged login that libsodium refuses, so libsodium stays. In a lab run, all 28,000 people in a reconnect storm got back in within 9.2 seconds. The hosted hardware has not been load-tested. The wire protocol is unchanged, so browsers needed no update. [How many people one server holds](/blog/how-many-people-one-server-holds/)

## December 4 · One room interface

**Create a room** makes a peer-hosted room in one step and shows its link, with 39 words on screen instead of 167. **Join a room** takes a link, or two words and a PIN. A guest who opens a link sees two lines about who sees what and one **Join this room** button. Settings keeps three choices, and the rest moved under **Advanced**. [One room, fewer words](/blog/one-room-fewer-words/)

## December 4 · Faster HQC-5 in constant time

SDK 0.23.0 makes HQC-5 about 20 times faster under Bun and 29 times faster in Chromium. Its new polynomial multiplication has no branch or memory address that depends on secret data. Browsers now encapsulate to a peer’s prekey as soon as it arrives and open capsules in a pool of up to four workers. In a three-member group on local services, one text now arrives in 25 to 60 ms. Words-and-PIN rooms changed their wire format again, so every member needs the update. [Twenty-nine times faster HQC](/blog/faster-hqc-in-constant-time/)

## December 4 · A fresh key for every message, and envelopes for groups

SDK 0.22.0 gives each message in a words-and-PIN room its own single-use ML-KEM-1024 and HQC-5 key for each recipient, taken from a small pool, so a message no longer waits for a three-step exchange. [A fresh post-quantum key for every message](/blog/fresh-post-quantum-key-every-message/)

Peer-hosted groups gain end-to-end envelopes: each message is sealed for its recipients, so a member who forwards it cannot read it unless it is also a recipient. Before this release a forwarding member decrypted group text, although our privacy policy promised end-to-end encryption. The field note records the correction. Groups created earlier were retired. [The forwarder was reading](/blog/the-forwarder-was-reading/)

## December 4 · Named rooms use fresh keys for each message

Create a new named room and send its new invitation. The new room requires both ML-KEM-1024 and HQC category 5 for every new message or file, separately for each recipient. Earlier named invitations are retired. If a direct connection fails, an ordinary room can use its operator’s capped relay for messages and files up to 1 MiB. Larger files resume automatically when the direct path returns. Rooms with a fixed sending schedule wait for a direct connection. [How rooms connect](/protocol/#joining-a-room)

## December 3 · Joining from a different clock or IP network

A member-kept invitation now accepts a guest whose clock is a few seconds behind. A host with IPv6 also looks up an IPv4 address when its guest may need one. Two Chromium browsers on one Linux machine exchanged messages and verified files through separate routers at both five-second clock offsets and with an IPv4-only guest. The home Wi-Fi to mobile-data retest is still open. [Network lab measurements](https://github.com/p2party/p2party.com/blob/master/docs/validation-history.md)

## December 3 · See where a room invitation stopped

Choose **Copy connection report** on each device before retrying. In a named room, open **Connection** to find it. The report shows when the browsers found each other, which connection they selected and whether the other person’s browser acknowledged a message. For a room kept by its members, it also shows booking refusals and how much data the introduction took. You can compare the reports without sharing the invitation, names or network addresses. [Two-person retest](https://github.com/p2party/p2party.com/blob/master/docs/validation/2026-12-03-room-retest.md)

## December 2 · Inviting someone from another device

In **Create a room**, use the suggested name or choose **Create peer-hosted group**. **Show QR code** lets a phone open either invitation. The named-room code fills in the name. The peer-hosted group code opens a reusable invitation. For a named room, **Copy invite** also includes the four PIN words. Members keep the peer-hosted group roster on their devices. A named room asks for explicit agreement to its server’s IP disclosure, Terms and Privacy Policy before connecting. [Joining a room](https://p2party.com/protocol/#joining-a-room) · [Peer-hosted groups](https://p2party.com/protocol/#private-groups)

Two browsers could both check in and still miss each other if their clocks disagreed. We reproduced this with a two-second offset. Browsers now use both introduction servers’ clocks to find the same batch of encrypted offers and can keep looking for the rest of the booked minute. The original phone test stopped during discovery, before either browser could test the direct connection. [Browser fix](https://github.com/p2party/p2party-js/commit/6268354ca926a13a42a005b2c2b0e05b4b5ad371) · [Introduction server fix](https://github.com/p2party/p2party-server/commit/7ca8b0217f82f3d0dcaa6143eb4e33cd3ea19abb)

A volunteer can introduce two people into the same peer-hosted group used for messages, files and voice. Volunteering is off by default. Both guests verify each other’s contact code, then their browsers finish the introduction. Three local browser profiles verified that files still arrived after the volunteer stopped forwarding. [How volunteer introductions work](https://p2party.com/blog/can-browsers-help-peers-reconnect/)

## December 2 · Choose your account’s signing algorithm

Open **Account** to create or restore your account with Ed25519, ML-DSA-65 or SLH-DSA-SHA2-192s. Keep the algorithm name with your recovery words. Your browser can authenticate a peer who chose a different algorithm. Private groups use fresh keys for each group, and hosted blind introductions still use a temporary Ed25519 credential. [How account signing works](https://p2party.com/protocol/#retiring-cryptographic-algorithms)

In a public-site test, peers using different post-quantum signatures exchanged messages and recovered a byte-identical file after refreshing. [What we measured](/protocol/#retiring-cryptographic-algorithms)

## December 2 · Follow a vote through a delegation

The [new field note](/blog/how-to-delegate-one-vote/) follows a cooperative member who hands someone her vote and later wants it back. It explains what the ledger can verify and asks whether the timing could reveal her choice. The reading guides now prepare their text before it reaches your browser. The diagrams, wallet lookup and live checks remain interactive.

## December 2 · See who receives your group data

Private group settings explain how your peers, the introduction servers and the address lookup service receive data. Change the invitation, recovery or lookup setting to see the effect before you start. The same explanation is available inside the group. [How private groups connect](/protocol/#private-groups)

## December 2 · Joining by link or by name

**Create a room** explains who keeps the member list for each invitation type. Guests can open a private group link or paste it under **Join a room**. If the booking service loses a reply, the browser retries with the same reservation. When a direct connection fails, the guest sees which step needs attention. [Room guide](/protocol/#private-groups)

The testnet’s homepage entry follows a test unit from its sender to its next owner. The research review traces the hybrid used for blind introductions and compares native ML-KEM and HQC timings. [How the testnet checks a payment](/protocol/#the-public-testnet) · [Handshake research](/blog/ai-math-and-p2party-keys/#december-2-what-would-an-alternative-handshake-buy)

## December 2 · Verified on the public service

Two guests left the same invitation open after the daily allowance ran out. At midnight UTC, both joined automatically. When the founder closed their tab, the group elected a host in 13.2 seconds. A fourth browser opened the original link during the election and joined 21.8 seconds after the closure. All four browsers shared one internet connection. [Handoff measurements and test procedure](https://github.com/p2party/p2party.com/blob/master/docs/rolling-group-membership.md#invitations-during-a-handoff)

## December 1 · Guests can still join after the host leaves

Share the hosted group link once. Several friends can open it together, and later visitors can keep using it when the group changes hosts. The remaining members see a status banner. **Revoke group link** closes access for future guests. Idle hosts now send one lookup per admission window every five seconds. The previous client sent two. Completed introductions release their sponsored places immediately. If the daily allowance runs out, an arriving guest sees the next attempt in their own time zone and can leave the tab open to join automatically. [How hosting transfers](/protocol/#private-groups)

## December 1 · Open a link to join a private group

Choose **Host a private group** and send the link. The guest’s browser uses blind rendezvous and returns its signed reply automatically. The same group supports text, files, voice and coordinator handoff. A same-tab refresh can restore the conversation. Hosted links recover automatically when a previously connected member is reachable. Hosts can choose peer-only recovery before inviting anyone. Messages, files and voice use direct peer connections. P2party’s servers handle discovery and handshakes. [Joining and returning](/protocol/#private-groups)

## December 1 · Files and voice in private groups

In **Host a private group**, drop a file into the conversation, choose the paperclip, or record a voice message with the microphone. A file can reach another guest directly or through the coordinator. Recipients can download it once their browsers verify all its bytes. Keep the group open until the send finishes. [Private groups](/protocol/#private-groups)

Chromium, Firefox and WebKit shared a file and voice note with the default address lookup. With STUN switched off, the mixed-browser group could not connect in one local test. [Browser results and connection settings](https://github.com/p2party/p2party.com/blob/master/docs/rolling-group-membership.md#forwarding-group-messages-and-receipts)

## December 1 · One Join button and automatic host handoff in private groups

With the private exchange option, share the offer. Your guest chooses **Join group** and returns a private reply. The browsers set up delivery paths and backup connections. A prepared group can keep chatting and admit someone new when the coordinator goes away. You can restrict address sharing under **Privacy settings**. [Joining and host handoff](/protocol/#private-groups)

In a named room, **Copy invite** now fills in the room name for your guest. They enter the four PIN words or paste the complete invitation. **Enter room** connects them after showing which server will introduce them. [Joining a room](/protocol/#joining-a-room)

A room can grow beyond eight people and continue past its old membership-history budget. Newcomers verify signed changes in small pieces. [Browser checks and measured sizes](https://github.com/p2party/p2party-server/blob/master/tools/peer-signaling/private-group.md)

## December 1 · Private groups can change coordinators

Version 2 introduced signed membership changes. Its eight-browser trial showed that a group could elect a successor and admit another guest after the founder closed their tab. [Version 2 field measurements](/blog/can-browsers-help-peers-reconnect/#earlier-measurements-with-the-version-2-client)

## December 1 · Three-person chat without a signaling registration

The original three-person group verified contact codes through a separate private conversation. Two guests who made a direct connection could keep chatting after the host left. [Original browser implementation](https://github.com/p2party/p2party.com/commit/625d373)

## December 1 · Volunteer introductions in Account

A volunteer can now help two people connect without registering their conversation with signaling. Volunteering starts off. A private invitation opens inside the ordinary homepage and can also be inspected with a saved offline reader. The participants exchange their own contact codes, then chat directly after the volunteer leaves. [How to try it, and what the volunteer can see](/blog/can-browsers-help-peers-reconnect/)

## December 1 · Keep chatting after the introduction

A blind invitation covers one minute of help finding each other. When the minute ends, connected browsers can keep exchanging messages without another booking or payment. A fresh invitation reconnects peers who lose their link after expiry. We tested four pairs starting together, then a fifth joining while the other four continued. In a separate group-discovery experiment, three browsers each verified the other two contacts. [Room capacity and measurements](/protocol/#blind-rendezvous) · [Open blind chat](/blind-chat/)

## December 1 · Lighter pages and fewer requests to find a peer

The blind-chat page now gives the host one free invitation to share. The guest opens the link and chooses **Connect to peer**. Both have three minutes to choose Connect, and the second person's click starts their shared minute. Connection progress appears in one place. The optional testnet checkout shows the total price before opening a wallet. [Start a blind chat](/blind-chat/)

On a cold mobile Chromium visit, the new build loaded 318 KB of JavaScript for blind chat, down from 1.63 MB. The wallet welcome screen loaded 3.7 KB, down from 2.06 MB. Choosing a wallet action loads the integrity-checked signer. The downloadable wallet still includes the whole signer for offline use. The two stores can now return each verified checkpoint and all five encrypted chunks in one request. The 500 ms schedule still downloads about 34 MB per connected browser-minute. [Wallet](/wallet/) · [Protocol and privacy](/protocol/#blind-rendezvous)

A Firefox host and a WebKit guest who had stalled during setup exchanged messages in 5.05 seconds on the published release. A Chromium pair made 318 store requests, down from 467, and delivery in both directions took about 4.4 seconds in each version. The page now shows when browsers exchange connection details and when they open the direct link. [Live trials and the late-write fix](/protocol/#blind-rendezvous)

## December 1 · You can wait for your guest

On p2party.com, a WebKit guest waited 65 seconds for a Firefox host. Their shared minute started when both were ready, and both received a message within 8.49 seconds of the host’s click. The test used two browsers on one network. The page now shows progress through discovery, direct connection and encryption, and offers a retry if the route fails. [Start a blind chat](/blind-chat/) · [Reproduce the public test](https://github.com/p2party/p2party.com/blob/2118e27/e2e/hosted-blind-chat.mjs)

## November 30 · A second validator checks the testnet

The explorer now reads validator 2’s independently replayed copy by default. Open **Network details and validators** to compare the same receipt on validator 1. Wallet developers can submit signed payments to either RPC. Validator 2 checks the ordered payment locally before acknowledging it. Both nodes share one operator and one machine. [Testnet explorer](/explorer/testnet/) · [How the testnet checks payments](/protocol/)

## November 30 · Create a blind chat with one link

Choose **Create a room → Other ways to connect → Try blind chat → Create free invite link**. Choose Connect in either order. The servers give you a free one-minute introduction once both people are ready. Connected browsers can keep chatting after that minute ends. To support the operator, you can instead approve one test P2PARTY in your wallet. Your guest needs only the link. Both store addresses belong to one operator, who can observe both ends of a booking.

Two browsers on one machine used the public stores. Creating the invitation took 0.84 seconds. From **Connect**, they authenticated in 3.83 seconds and exchanged verified messages in both directions in 3.98 seconds. The 500 ms schedule uses about 34 MB per connected browser-minute. [Open blind chat](/blind-chat/) · [Protocol, measurements and privacy](/protocol/#blind-rendezvous)

In the published-site check, both messages arrived **3.45 seconds** after Connect. The browsers completed 348 scheduled store requests with a median of 92 ms and p95 of 170 ms. The testnet’s 0.8.1 RPC release also uses the shared precomputed table of valid transfer sizes. [Release measurements and conditions](https://github.com/p2party/p2party-server/tree/master/deploy/rendezvous)

## November 30 · Smaller blind-chat downloads and faster payment verification

Open **Create a room → Other ways to connect → Try blind chat** to invite someone. The host can use our sponsored pair of stores in one click or enter an independent pair under **Use your own servers**. The guest opens the private invitation. The browser finds the matching signed settings automatically. The handshake code examples stay in the developer lab.

The compact blind-chat profile uses 89.8% fewer carrier bytes per public scan and carries large offers across fixed slots. The on-device demonstration and participant-store chat both support it. [Try with a peer](/blind-chat/) · [Read the measurements](/blog/what-twelve-seconds-of-blind-discovery-costs/)

Four local validators reached 521.53 wallet-verified payments/s under a 1,000/s offered workload, compared with 468.19/s in matched reference runs. The public testnet continues with one operator. [Benchmark and limitations](https://github.com/p2party/p2party-server/blob/9889a5b6db7a341d067243845f1c017e6f302f0d/tools/ordering/payment-capacity.md)

## November 30 · Faster blind introductions and wallet receipts

Two visitors can now use participant-provided HTTPS stores to exchange encrypted messages. The regular testnet wallet downloads two bounded receipt batches concurrently, and the one-tab discovery trial starts on the fast schedule. [Open blind chat](/blind-chat/) · [Refresh a testnet wallet](/wallet/).

Six trials completed in 654–731 ms and each retained full cover reads. Four-validator payment bursts reached 496.51 wallet-verified payments/s. [Discovery results](/blog/what-twelve-seconds-of-blind-discovery-costs/) · [Payment timings](https://github.com/p2party/p2party-server/blob/3cb12ba06ba3f57ecccab78a9615ae6e192c99c8/tools/ordering/payment-capacity.md)

## November 30 · Room preview and faster discovery

The homepage’s room preview uses the same file card and messages as a real room. It shows how a recipient keeps verified chunks through a dropped connection. Use the links beside it to explore hybrid key exchange, run blind discovery or inspect the testnet. The browser discovery experiment now reports elapsed time, requests and total bytes. [Run the experiment](/blind-chat/demo/) · [Discovery measurements](/blog/what-twelve-seconds-of-blind-discovery-costs/) · [Native validator measurements](https://github.com/p2party/p2party-server/blob/5c2aab68bf6243631afb12096d85c8ff9f092bf4/tools/ordering/component-timings.md#hashing-the-sparse-commitment-with-the-native-provider)

## November 30 · Discovery and algorithm changes

The landing page leads with room creation and the courtyard illustration. The protocol links underneath it open file recovery, key exchange and a working two-store discovery trial. Visitors can start or stop the trial and see its actual result. The wallet and room pages explain which signing and key exchange suites they depend on and what happens when one is retired. [Discovery lab](/blind-chat/demo/) · [Algorithm retirement](/protocol/#retiring-cryptographic-algorithms)

## 30 November 2026

The homepage links directly to the hybrid post-quantum handshake, peer-to-peer file recovery and the two-store blind rendezvous experiment. The protocol guide explains how browsers find each other in the prototype and what public signaling sees today. [Room protocols](/protocol/#how-browsers-agree-on-keys) · [Blind rendezvous](/protocol/#blind-rendezvous)

**Refresh an open room.** You can refresh the same tab within 15 minutes of your last activity and reconnect automatically. Leaving, opening a fresh tab or returning after the grace period requires the four PIN words. [How room access works](/protocol/#joining-a-room)

The homepage courtyard follows a real SDK message from plaintext to ciphertext and back. The cat on the roof sees the encrypted bytes. In the chat itself, the cat now fits inside the available message area as invitations, notices or the keyboard change its height. [See the courtyard](/)

**Faster receipt lookup.** The ordering validator now finds its latest execution certificate through an index. With 4,096 test checkpoints, a warm lookup and JSON decode took 0.017 ms, down from 14.083 ms. The public testnet continues to serve its single-operator ledger. [Timing study](https://github.com/p2party/p2party-server/blob/11b4a55a4ad208cfe2f1338d89f7c44fe5807034/tools/ordering/component-timings.md#looking-up-the-latest-execution-certificate)

**More space to chat on phones.** The menu beside the p2party logo opens people, invitations and site navigation. The room name and status share one row with Connection and Leave. [Open Rooms](/rooms/)

Messages now have the full width of the composer. Use Shift+Enter for a new line. Send stays in the bottom-right corner as the draft grows. Attachments, voice and **Relay once** sat on the left in this earlier release.

That release offered a one-message TURN option. The current web client uses peer connections for room content.

**Opening and sharing a room.** Choose **Create a room** on the homepage to get a suggested name, or choose **Join a room** to enter a friend’s words. **Copy invite** copies everything a guest needs. Open **More sharing options** for the name link or QR code. On the protocol page, each topic now takes you straight to its chart. [Homepage](/) · [Walk through the protocol](/protocol/#walkthrough)

**Spoken room invitations.** Every new room starts with a two-word name and four PIN words generated by your browser. A guest can type both on a fresh device. A link or QR code fills in just the name. Opening the room in a new tab asks for its PIN again. **Connection → Relay only** sets a persistent route preference. **Relay once** beside Send applies to one text, file selection or voice note. [Room protocol](/protocol/#joining-a-room)

SDK 0.24.0 retires the public shortcuts that created a link-only room. Existing invitations still open. [Update a room integration](/developers/#send-a-message-between-two-browsers)

**Faster ledger receipts and wallet proofs.** Four local validators settled 185.23 verified payments/s in 256-payment bursts. Reusing the checked native tree cut the median time to retrieve and verify one recipient’s unit from 891.80 to 6.36 ms. The study separates signatures, journal writes, quorum waits, state execution and wallet checks. [Protocol and timings](/protocol/#how-many-payments-can-the-network-settle)

The funded wallet paid 4,096 recipients in three transactions. An earlier three-run study recorded 28.2 signed payments/s. A wallet verified a 1,697-recipient payout with one validator offline. [Measurements and limits](https://p2party.com/protocol/#how-many-payments-can-the-network-settle)

A funded development ledger paid 1,024 distinct recipients in one signed transaction. The test checked all 1,024 credits, a complete rollback and recovery by a second local database. [Protocol and timings](/protocol/#paying-a-thousand-recipients)

A local native-format payout reached 4,096 distinct recipient keys, and every recipient’s onward spend verified. The protocol guide compares the cost of crediting 1,024 people at once with collecting 1,024 independent signatures. [Native transfer-tree study](/protocol/#paying-a-thousand-recipients)

The homepage now introduces rooms, the proposed relay economy and community voting. Seven protocol illustrations cover messages, payments, reversible delegation and validator agreement. They advance every 1.8 seconds in view, offer a pause control and start in manual mode for reduced motion. The field note reports what a shop verified with both wallets offline and how long local validators took to certify a payment. [See how delegation works](/protocol/#walkthrough-voting) · [Try both offline payments](/protocol/#walkthrough-handoff) · [Read the field note](/blog/paying-with-both-wallets-offline/)

SDK 0.15.3 introduced native codecs. It decodes transfer identifiers with the runtime’s native hex codec, and packs file metadata directly into the existing wire format. The crypto module has the same verified bytes as 0.15.2. [SDK 0.15.3 release](https://github.com/p2party/p2party-js/releases/tag/v0.15.3) · [Measured costs](/blog/recovering-transfers-and-verifying-ledger-moves/#reading-a-signed-payment-without-wasting-a-copy)

Signaling server **0.5.0** and ledger client **0.3.0-testnet.1** let holders spend an older unit in one payment from height 4. The testnet keeps its public genesis and its first three signed receipts. Wallets can stay offline through activation. The updated grant tool uses the same transfer. [Protocol and activation](/protocol/#testnet-1-upgrade-at-height-4) · [Explorer](/explorer/testnet/)

Wallet tests covered restoring an old backup, paying a request issued before activation, receiving offline and spending again. The JSON-RPC examples cover ethers and viem. [Client download and examples](/developers/#sign-an-upgraded-testnet-1-payment)

Website visitors now reach HTTPS on the first redirect, including through old www links. Room paths and query strings carry through. [Open Rooms](/r/)

The development server can now tell a wallet whether a v2 move is invalid or whether the machine failed to verify it. Two local workers checked all 259 reference cases. A new section of the field note explains retries, the identifiers a wallet can compare and how the two signature families store keys. The public wallet and explorer still show the public testnet. [Read about the validator](/blog/recovering-transfers-and-verifying-ledger-moves/#when-a-validator-cannot-check-a-payment) · [Roadmap](/roadmap/)

Developers on Linux x86-64 can download the native worker with its build record, executable checksum and rules digest. The preview passed the release build, sanitizers and 20,000 fuzz inputs in Linux CI. [Native worker preview 1](https://github.com/p2party/libdemos/releases/tag/ledger-worker-v2-preview.1) · [Build and test results](https://github.com/p2party/libdemos/actions/runs/46317949057)

## 29 November 2026

Signaling server 0.3.0 went live on 29 November. After deployment, the public validator returned the same genesis and the three receipts already recorded in the wallet. Room pages now load the code for the next screen as you approach it. Field notes arrive as readable HTML with only their own diagrams. We also measured transfer recovery in the development SDK and checked the native v2 ledger rules against 259 reference vectors. [Read the field note](/blog/recovering-transfers-and-verifying-ledger-moves/)

The contact addresses on the security, about and legal pages are readable with JavaScript switched off. [Security contact](/security/)

### Signaling server 0.3.0

- A returning browser can reconnect to a different worker. PostgreSQL records connection ownership, queued messages and departures.
- The server keeps offline identities and room memberships for 90 days by default. When all places belong to recent users, a new identity is asked to retry.
- A disconnected RPC client gives up its place in the request queue. Wallets and the explorer continue to use the same testnet genesis. [Server source and tests](https://github.com/p2party/p2party-server/tree/4ce8f27146ddd7e1b4e0bc77c27be4d04a732eb7)
- During the first rollout attempt, the public ledger temporarily returned HTTP 503. The playbook had issued the database certificate for an example address. Restoring the certificate and access rule restored reads at height 3. The playbook now checks the address and subnet before touching PostgreSQL. [Deployment correction](https://github.com/p2party/p2party-server/commit/c9340c4f57a7297029ed3528324db27d39813886)

## 27 November 2026

### Website

- A browser wallet for the testnet: create one, back it up, restore it in another browser and check for payments. [Wallet help](/wallet/help/)
- An explorer for the testnet, where anyone can look up a transfer receipt by height or ID. [Explorer](/explorer/)
- The protocol guide lets you play or step through a handshake, a payment, the commitment tree, a consensus vote and an offline payment. [Protocol](/protocol/)
- The site moved to SDK 0.15.2 and signaling server 0.2.4.
- Two fresh pairs of browsers exchanged a message and a 32 KiB file through the public service, one directly and one through a relay. [Results](/blog/rooms-after-signaling-v5/)

### SDK 0.15.2

- Built its cryptography module with Emscripten 7.0.1. The module’s bytes did not change from 0.15.1.
- Rooms still use peer protocol 4 over signaling protocol 5.
- The release has its own integrity-checked files on the CDN.

### SDK 0.15.1

- Browsers keep each peer’s message keys only in memory; a reload starts a new key exchange.
- Saved rooms load their messages in one step, and repeated reads give the same result.
- After a signaling outage, only the missing peer connections are repaired; healthy ones stay open.
- Purging an identity tries to leave each of its rooms and reports which leaves the server confirmed.

### SDK 0.15.0

- Requires a signaling server that speaks protocol 5, from server 0.2.0. Upgrade the server first.
- Contacts and blocked peers follow a peer’s proven identity key, even when the server gives them a new ID.
- A file that was being sent can resume after the sender reloads the page.
- If the browser could not delete a file, the SDK says so and can try again after a restart.

### Signaling server 0.2.4

- Checks each browser’s login signature with version 0.2.11 of the `@ondemos/core` library, pinned by its checksum.
- Its Linux release passed 353 server tests, including logins through two signaling processes.
- That library builds on libsodium 1.0.22.

### Signaling server 0.2.3

- Added a way for wallets and copies of the ledger to check that they follow the same testnet genesis.
- The transfer checker reports a failure of its own signature provider as unavailable, and still rejects invalid transfers.
- The live testnet kept its first three receipts.

### Signaling server 0.2.2

- Removes an offline identity and its room memberships after 90 days without a login.
- When the identity table is full, it makes room by removing the oldest offline identities, never those online or reconnecting.
- Adds the database index it uses to find identities by their last login.

### Signaling server 0.2.1

- Started the testnet: 128 valueless units and one validator that orders signed transfers.
- Recorded its first grant and two spends of the same unit, made with ethers and viem.
- Wallets using ethers or viem can read heights and balances.

### Signaling server 0.2.0

- Speaks signaling protocol 5. Browsers sign a login challenge tied to the server’s address, and join rooms by a hash of the invitation.
- Earlier clients are refused with a clear message. Deploy this server before SDK 0.15.0.
- Checks a release’s settings before stopping the running server.

## 9 September 2026

### Website

- Moved to SDK 0.14.10 and signaling server 0.1.4, which addressed peer reconnection and the recovery of interrupted transfers. [Release notes](/blog/after-the-desync-fixes/)
- Pages are prerendered in a form that works under the site’s strict content security policy.
- Room QR codes display and download correctly, checked in Chromium and Firefox.
- Fixed the page size and chat scrolling on phones.

### SDK 0.14.10

- Never connects the browser’s Redux developer tools, so identity secrets cannot end up in an extension’s history.
- Replaced a general validation library with small local checks.
- New uploads of the cryptography module to the CDN are compressed, from 211,350 to 91,616 bytes on the wire.

### Signaling server 0.1.4

- Creates an identity record only after the browser proves it holds the key.
- Limits connections, identities, messages and room joins, and checks its database connection is encrypted.
- Removes requested URLs and request headers from the web server’s logs.
