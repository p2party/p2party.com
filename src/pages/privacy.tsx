import { Link } from "../components/link";
import {
  LegalDocument,
  SectionHeading,
  Para,
  Ul,
} from "../components/LegalDocument";

const PrivacyPage = () => {
  return (
    <LegalDocument title='Privacy Policy' updated='2026-12-24'>
      <article className='site-paper site-article-column blog-prose'>
        {/* 1 */}
        <SectionHeading>1. Introduction</SectionHeading>
        <Para>
          This Privacy Policy explains how the operator of p2party
          (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;) handles
          information when you use the p2party platform (the
          &ldquo;Service&rdquo;) to create peer-to-peer (P2P) mesh networks for
          live chat, file transfers and offline text delivery. We are committed
          to protecting your privacy and complying with the General Data
          Protection Regulation (EU) 2016/679 (&ldquo;GDPR&rdquo;), the ePrivacy
          Directive 2002/58/EC, and all other applicable European Union
          data-protection legislation.
        </Para>
        <Para>
          By using the Service you acknowledge that you have read and understood
          this policy. If you do not agree, please discontinue use of the
          Service.
        </Para>

        {/* 2 */}
        <SectionHeading>2. Data Controller</SectionHeading>
        <Para>
          The data controller for the purposes of the GDPR is the operator of
          p2party. You may reach us at{" "}
          <Link
            href='mailto:privacy@p2party.com'
            className='text-orange-600 underline dark:text-orange-400'
          >
            privacy@p2party.com
          </Link>
          .
        </Para>

        {/* 3 */}
        <SectionHeading>3. What Data We Process</SectionHeading>
        <Para>
          p2party is designed to minimise the data we handle. We do <em>not</em>{" "}
          require accounts, email addresses, or any personally identifiable
          registration information. The categories below describe the limited
          data that our infrastructure touches:
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.1 Signaling Server
        </h3>
        <Para>
          Rooms are kept by their members, and our signaling server holds no
          member list. It relays the first exchange between a person joining and
          a room in two cases: when a room link’s private introduction (section
          3.8) is slow or fails, and when a room lets people join with its words
          (section 3.10). For each of these ways in, one member keeps a
          connection to the server open: for a link, the person managing
          invitations, for as long as the link is live; for words, the member
          who turned them on. Each such connection signs in with a key made for
          that connection, not with anyone’s identity key.
        </Para>
        <Para>
          The server’s database holds only the ways in that are open now and the
          requests to use them, each under a keyed hash of a value derived from
          the room’s link or words. The key changes at midnight UTC, so no table
          or log holds the value itself. These tables are left out of the
          database’s write-ahead log, its replicas and its physical backups, and
          a crash empties them. An open way in is kept while its member stays
          connected and for two minutes after; a request is kept for at most 60
          seconds. A person the server let in is remembered only with their own
          connection, in the memory of one server process, until it closes.
        </Para>
        <Para>
          What this means in practice: the operator of the signaling service
          sees the IP address of a member keeping a way in open and when that
          member is online, and the IP address and time of each person who comes
          in that way, whether the words they typed were right, and the size and
          timing of the encrypted frames it relays. The server receives no
          member list or message plaintext, but the operator may infer who
          joined the same room. From a room’s words it receives only a hash, and
          anyone who sees that hash can test guesses of the words offline,
          paying an Argon2id run over 64 MiB for each guess. The words are
          generated with 66 bits, so someone who already knows the room’s
          two-word name needs about 8.8 × 10¹² guesses on average. Section 3.4
          explains how a room’s keys are checked.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.2 STUN Server
        </h3>
        <Para>
          The STUN (Session Traversal Utilities for NAT) server reflects your
          public IP address back to your browser so that direct peer connections
          can be established. The lookup operator can see each requester’s
          network address and time. We configure our hosted lookup service to
          keep no logs. Other operators choose their own logging policy.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.3 Peer connections
        </h3>
        <Para>
          Your browser sends live texts, files, voice and video over WebRTC to
          the members it links to. Those members can see your network address.
          Every member links to the person managing invitations and, where
          settings allow, to other members. A member can forward room traffic
          for members it links to, and cannot open the copies it forwards. If no
          direct link to a member is possible, your messages reach that member
          through the person managing invitations.
        </Para>
        <Para>
          A link may use a relay only if it was made through our signaling
          server (section 3.1), because both of its ends have then already shown
          that operator their addresses. On an interruption, a surviving peer
          connection can carry encrypted setup information, including through
          another room the two people share. An eligible TURN relay can carry
          setup information for a new direct connection. If that fails, it can
          also carry encrypted texts and files. Its operator sees both ends’
          addresses and the timing and volume of traffic. Only the recipients
          can open their messages and files. The room returns the relay when
          direct connectivity resumes, and a grant lasts at most 15 minutes.
          Every other link must be direct: if the browser sees a relay at either
          end, or an address that an operator publishes as its relay’s, the room
          closes it. A member who has not contacted that operator for the room
          never asks it for a relay or an address lookup. Members it links to
          directly still learn its address, and a malicious one could run its
          own end of the link through a relay to show that address to the
          relay’s operator. The browser cannot see that. A later safeguard is
          planned on the relay server itself, limiting what each grant can
          reach.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.4 Communication Content
        </h3>
        <Para>
          Live text messages and files travel between browsers over WebRTC data
          channels. Each link between two browsers starts with a handshake that
          combines an interactive Diffie-Hellman exchange over X25519 with a
          post-quantum ML-KEM-1024 exchange, and its records are sealed with
          ChaCha20-Poly1305 in fixed 65,490-byte cells. Above the links, every
          live text and file is sealed separately for each recipient with
          AES-256-GCM, under a content key that only that recipient can derive,
          from a single-use X25519, ML-KEM-1024 and HQC-5 prekey of theirs. A
          member that forwards a message cannot read a copy sealed for someone
          else. The author signs each text and each file’s description. Your
          peers store the conversation on their devices. A network observer
          cannot read its content.
        </Para>
        <Para>
          In standard hosted rooms, offline text delivery starts on. You can
          turn it off in Settings before opening a room. After two members
          exchange keys, the sender can leave a signed, encrypted copy for an
          unreachable member on both validator hosts. Both hosts currently share
          one operator. Readers download public batches and check them locally.
          A first download can include all remaining copies from the past 24
          hours. There are no sender, recipient or room identifiers in the
          public records. Uploads and downloads still reveal addresses, timing
          and exact record sizes. There is no padding or cover traffic for these
          copies. An operator may infer who communicated.
        </Para>
        <Para>
          After the receiving browser verifies and successfully processes a
          text, it sends each validator a deletion proof for that copy. The
          sender also requests deletion after receiving a live delivery receipt.
          The proof contains no names, participant identities or room
          identifier. The operator can link the requesting IP address to the
          deleted copy. This does not tell the operator whether a person read
          the text.
        </Para>
        <Para>
          Each copy uses a fresh AES-256-GCM key derived from a secret the
          recipient shared privately with the sender. Anyone who obtains that
          secret can open recorded copies for that direction. If you volunteer
          in Settings, your browser can also keep up to 8 MiB of encrypted
          copies per room for up to 24 hours and pass them to reconnecting
          members. Your browser removes a volunteer copy when it next syncs with
          the public deletion feed or when the copy expires.
        </Para>
        <Para>
          In rooms with adaptive call quality enabled, compatible peers encrypt
          each audio or video frame with a key sealed for that recipient. Packet
          sizes and timing may reveal when someone speaks or moves. You can turn
          adaptive call quality off in room settings. Neither path pads live
          media, including when another room member forwards the encrypted
          frames.
        </Para>
        <Para>
          Where the keys come from: a room link names the room’s founding
          record, and your browser checks the room’s signed member history from
          that record, so the servers that carry the first exchange cannot
          present a room of their own. Someone joining with a room’s words has
          no such record the first time. Anyone who knows the current words,
          including an operator that guessed them from the hash described in
          section 3.1, could present a room of its own to that person, who could
          not tell it from the real one by those words alone. To check a peer’s
          identity keys, choose Verify beside their name and compare the eight
          words with that person over a separate trusted channel. This checks
          the keys only in the session in which you compare; the app does not
          warn you if a person’s key differs next time.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.5 Local Browser Storage
        </h3>
        <Para>
          The Service uses your browser’s IndexedDB and, where your browser
          supports it, the Origin Private File System for received files, to
          hold your long-term identity keys, the rooms you have joined and what
          a reload needs to return you to your seat, your message history,
          received file data and files waiting to be sent. You can clear this
          data through your browser settings.
        </Para>
        <Para>
          Your room stays connected while you browse pages such as Protocol or
          Blog in the same tab. Other members can still send you messages.
          Opening another site page stops outgoing call audio and video. Use
          Back or select Rooms to return. Choosing Leave room clears your local
          room history and return key. Joining as a new member cannot restore
          missed texts.
        </Para>
        <Para>
          Reloading, visiting another site in the same tab or closing the tab
          can interrupt the connection. A room with offline text delivery can
          resume in the same tab for up to 24 hours. Other rooms use a 15-minute
          window. If you enable “Remember rooms on this device” before entering
          a room with offline text delivery, the browser can save an encrypted
          return key for up to 24 hours on a normal tab close. An encrypted copy
          stays in local storage until the browser finishes saving it in
          IndexedDB. The device key stays in IndexedDB. Anyone using that
          browser profile can resume the saved room until expiry.
        </Para>
        <Para>
          A room’s words and PIN are turned into keys in your browser and are
          never sent to a server. When the site loads, it removes the saved keys
          of the words-and-PIN rooms our server used to keep, which are retired.
        </Para>
        <Para>
          An active reusable invitation stays after # in the address bar, even
          after joining. Copying that address invites others until the link is
          revoked. Without a reusable invitation the room can show a local #room
          address that does not admit anyone. Browsers do not send URL fragments
          to the web host in HTTP requests, but browser history and history sync
          may retain a link you opened.
        </Para>
        <Para>
          An identity created from a recovery phrase can be restored in another
          browser from those 24 words, together with the password you chose for
          them if you set one. That phrase is derived one way into the key and
          is shown at creation and is not retained by the app. The identity key
          remains in browser storage; a compromised browser, extension or
          application origin can access it. An identity created without a phrase
          has no such route: if you clear site data, use a different browser
          profile, or lose the device, that identity and everything stored under
          it is gone, and nobody, including us, can recover it.
        </Para>
        <Para>
          On a phone or tablet, the site may offer to install itself as an app.
          If you turn that offer down, your browser’s local storage keeps the
          time of your choice for 30 days, so that the offer does not return
          sooner. That time is never sent to a server.
        </Para>
        <Para>
          The site also registers a small service worker, /sw.js, which is what
          lets a browser install it and open a room page without a connection.
          It keeps, in your browser’s cache storage, copies of the site’s own
          public pages and files: the code and images it is made of, and its
          pages as they were last sent. They are the same for every visitor. The
          cache excludes the parts of an address after # or ?, messages, shared
          files and wallet data. Nothing it keeps leaves your device. When you
          tap a local notification, the worker uses a temporary browser tab ID
          to bring the tab that received the text forward. A Web Push alert has
          no tab ID. The worker checks the paths of open pages to bring a room
          tab forward or open the rooms page. A new version of the site replaces
          the copies of the old one, and clearing the site’s data in your
          browser removes them. Offline, it opens a page it has kept, or shows a
          short page of its own when it has not. It leaves requests to other
          sites, and the wallet, to your browser.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.6 Cookies &amp; Tracking
        </h3>
        <Para>
          We do not use cookies, web beacons, pixels, fingerprinting, or any
          third-party tracking or analytics services. We do not serve
          advertisements.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.7 Testnet wallet, explorer and status checks
        </h3>
        <Para>
          The testnet wallet&rsquo;s &ldquo;Check for payments&rdquo;, the
          explorer, the balance lookup on the wallet help page and the status
          line on the changelog send requests from your browser to
          signaling.p2party.com, the host that runs the signaling service and
          the testnet validator. As with any request, the operator sees your IP
          address and the time of each request.
        </Para>
        <Ul>
          <li>
            Checking for payments asks for a range of public ledger heights. It
            does not name your receive requests.
          </li>
          <li>
            Opening the testnet explorer requests the chain head and up to six
            recent receipts. Looking up a height or receipt ID sends that query
            to the validator.
          </li>
          <li>
            A balance lookup sends the public handle you enter, so it shares
            that handle with the operator, together with when you checked it.
          </li>
        </Ul>
        <Para>
          The developers page asks registry.npmjs.org for the latest SDK version
          only when you press its check button.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.8 Blind-chat invitations and store access
        </h3>
        <Para>
          In the one-device trial both stores run in your browser. For a chat
          with another person, the standalone blind-chat page waits for the
          guest to choose Connect. When you open a new room link, the room asks
          you to choose Join. Reopening a room link this browser already
          authenticated can start discovery immediately. Once discovery starts,
          the browser contacts the selected stores. Each operator can see your
          IP address, request times, traffic volume and the encrypted objects
          you submit. Each operator controls its own retention and logging. The
          secret in the link fragment stays in the browsers. Anyone you share it
          with can try to join. A private room prefers a separate signed address
          lookup. The Join screen names the operator. A browser that has already
          contacted its introduction operator for this join may also use that
          operator’s lookup. So may a browser that knocked at a room’s door, or
          keeps it, at that operator’s signaling server, when that is the lookup
          it agreed to. A browser that joins through members skips the operator
          it bypassed. The lookup sees an address and request time. With an
          HTTPS proxy or split-tunnel VPN this can be a different public address
          from the one seen during the introduction or at the door. Rooms can
          disable lookup. A peer you connect to directly can see your network
          address. Plaintext stays with the participants. If a room link’s
          introduction is slow or fails, your browser also tries the link’s
          backup way in, at the signaling server of the operator that runs the
          stores (section 3.1).
        </Para>

        <Para>
          The default hosted stores share one operator. It can match a host and
          guest by their access passes, IP addresses and timing. If a group uses
          that operator for every introduction, it can observe every visitor’s
          address and infer which guests joined the same host. The group keeps
          its member list in the browsers. The gateway counts requests and
          bytes. A sponsored booking needs no wallet. For a paid booking, the
          operator ties a fresh receiving commitment to the checkout and checks
          its receipt on the public ledger. The receiving commitment, purchase
          and access times can be correlated. The invitation’s room secret and
          the plaintext of the chat stay with the participants. You can also
          choose separately operated stores.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.9 Volunteer introductions
        </h3>
        <Para>
          Volunteering starts off. If you enable it in Account or room settings,
          the browser saves this preference locally. You choose the two people
          you invite and the forwarding limit. Opening a private invitation
          requests the ordinary homepage. The part of the link after the hash
          stays in the browser. A previously saved offline reader can inspect it
          without contacting the website.
        </Para>
        <Para>
          After you choose to connect, the volunteer and each directly connected
          peer can observe your network address, timing and traffic size. This
          introduction uses fresh public contact keys and certificates. It
          registers nothing with the signaling server and makes no ledger entry.
          Your browser contacts the volunteer without using an address lookup.
          Once you receive a room invitation, its lookup policy applies to the
          room connection. Share the invitation, reply and contact codes through
          private channels you trust.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.10 Rooms
        </h3>
        <Para>
          Members keep the signed member list on their devices. A request for
          the room page omits the part of the link after the hash. Before you
          choose Join, opening a new invitation requests the same files as any
          other visit to the room page. Joining by link and joining by words may
          then fetch different files, so the website operator may tell which way
          someone joined. A room link contacts the introduction stores in
          section 3.8. A guest who uses the link’s signaling fallback, rejoins
          through signaling, or joins with words lets the signaling server they
          contact associate their IP with the room. Fast room reconnection is on
          by default when a member reloads. Turn it off in Settings to try the
          blind introduction first.
        </Para>
        <Para>
          New rooms on this site enable words and a PIN by default. The person
          creating the room can turn this off before creating it. When enabled,
          the signaling server holding the words (section 3.1) sees the member
          who keeps the words available, and the IP address and time of everyone
          who joins with them. Your browser turns the words and PIN into keys
          and sends the server only a hash.
        </Para>
        <Para>
          Each guest connects to the person managing invitations. Other members
          can connect directly, including to prepare a successor. Direct peers
          may see one another’s network addresses. A guest can restrict address
          sharing to their inviter before joining. Each message and attachment
          is sealed separately for every recipient, and a member that forwards a
          copy cannot open it. Every message is addressed to all members when it
          is sent, so every member, the coordinator included, reads its own
          copy. A member that forwards also sees who sends to whom, sizes and
          timing. Once admitted, a guest receives the signed member history,
          including past members’ room keys and display names. Joining through a
          hosted introduction lets the booking gateway associate the two
          check-ins. The stores see IP addresses and timing. In the saved
          client, participants can carry the offer and reply themselves. The
          saved client starts with internet lookup off. Section 3.5 describes
          when you can reload a room with your local messages. Hosted private
          links enable automatic recovery. Two previously connected members can
          use the stores again to restore a lost connection. You can turn it off
          in Settings, under Advanced. Messages and resumable file parts are
          kept in browser storage. Leave room clears the local copy. Other
          members and servers can still hold copies (section 7). Expired records
          are removed when room storage next opens.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.11 Room notifications
        </h3>
        <Para>
          Local alerts use the Rooms badge, tab title and, with permission, a
          system notification. Your browser can keep the first unread position
          with the room’s return key. Mark as read only changes this device. Web
          Push is optional. It sends a browser subscription address to the first
          validator host. That host issues encrypted tickets valid for 48 hours
          and keeps no subscription list. A peer with a ticket can request a
          generic alert even without sending a text. The relay can associate
          that peer’s IP address and the alert time with the subscription.
          Turning on Web Push enables sending alerts unless you choose
          otherwise. You can change sending independently.
        </Para>
        <Para>
          Your browser’s push provider receives the subscription address and
          alert timing. The alert contains no message text, member name, room
          identifier or invitation. Changing to local alerts or turning alerts
          off unsubscribes this browser. Alerts already queued may still arrive.
        </Para>

        {/* 4 */}
        <SectionHeading>
          4. Legal Basis for Processing (Art. 6 GDPR)
        </SectionHeading>
        <Para>
          Where we process personal data (IP addresses seen by our signaling
          server, introduction stores, address lookup and relay), the legal
          basis is:
        </Para>
        <Ul>
          <li>
            <strong>Art. 6(1)(b), Performance of a contract:</strong> processing
            is necessary to provide the Service you requested (establishing
            peer-to-peer connections).
          </li>
          <li>
            <strong>Art. 6(1)(f), Legitimate interest:</strong> short-lived
            processing of connection data to maintain the security and
            availability of the Service, provided this does not override your
            fundamental rights and freedoms.
          </li>
        </Ul>

        {/* 5 */}
        <SectionHeading>5. Data Sharing &amp; Disclosure</SectionHeading>
        <Ul>
          <li>
            We do <strong>not</strong> sell, rent, or trade personal data.
          </li>
          <li>
            We do <strong>not</strong> share data with third-party advertisers
            or analytics providers.
          </li>
          <li>
            For optional Web Push we contact the browser’s push provider as
            described in section 3.11.
          </li>
          <li>
            We may also disclose data if required by a binding legal obligation
            under EU or member-state law (e.g., court order, law-enforcement
            request). A passive relay does not hold plaintext room messages or
            files. What our servers do hold, and therefore what such a request
            could reach, is described in sections 3.1 and 7: the ways into rooms
            that are open now, under a keyed hash that changes daily, requests
            to use them for at most a minute, relay grants, encrypted offline
            copies, temporary replay markers and access logs with masked
            addresses.
          </li>
        </Ul>

        {/* 6 */}
        <SectionHeading>6. International Data Transfers</SectionHeading>
        <Para>
          Hetzner Online GmbH hosts the signaling and STUN services in the
          European Union. The website uses Cloudflare for delivery and Amazon S3
          for static files. Cloudflare processes website requests, including
          connection addresses, at its edge. The location of the signaling
          database does not establish where a website request was processed.
        </Para>

        {/* 7 */}
        <SectionHeading>7. Data Retention</SectionHeading>
        <Ul>
          <li>
            <strong>Relay grants.</strong> The operator keeps a puzzle digest, a
            return-key digest and timestamps. A grant for a link made through
            our signaling server is recorded under a hash of a random value the
            server holds only in memory, and names no room or address. Every
            grant counts for one hour after issue, even if returned early,
            toward the hourly limit of the address that asked for it (an IPv4
            address or IPv6 /64) and of its /24 or /48. Those counts are held
            only in the memory of the process that issues grants, and no stored
            grant record holds an address. A grant lasts at most 15 minutes and
            is revoked when the connection it was issued over closes. The
            operator sweeps expired records once a minute in bounded batches.
          </li>
          <li>
            <strong>Signaling traffic:</strong> the encrypted frames between a
            person joining and a room are relayed and not stored, except while
            queued for a server on another host, where they are deleted once
            delivered and at the latest after 60 seconds.
          </li>
          <li>
            <strong>Signaling database rows:</strong> an open way into a room is
            kept while its member stays connected and for two minutes after; a
            request to use it, for at most 60 seconds. Rows under an earlier
            day’s key are deleted a minute after midnight UTC. None of these
            rows is written to the write-ahead log, a replica or a physical
            backup. The server keeps no identity or room membership.
          </li>
          <li>
            <strong>Optional public testnet:</strong> if you submit a native
            transfer to the P2Party testnet, its signed transfer and receipt
            become part of the public ledger history. Anyone can read and copy
            those records. Leaving a room or purging a device has no effect on
            that history. Chatting and exchanging files do not require a wallet.
          </li>
          <li>
            <strong>STUN data:</strong> not stored at all (stateless protocol).
          </li>
          <li>
            <strong>Communication content.</strong> Live texts and files travel
            over encrypted peer connections. Each reachable validator
            immediately deletes the encrypted offline copy when it accepts a
            valid deletion proof. It keeps a small marker without the message
            body to prevent replay until the original expiry, 24 hours after
            acceptance of the copy. If a validator is unavailable, the browser
            can retry. Remaining copies expire at that same deadline. Cleanup of
            expired rows runs periodically. Database logs, backups and copies
            made by others may last longer.
          </li>
          <li>
            <strong>Browser-local data:</strong> identities, joined rooms and
            received content persist until you delete them or clear site data.
            An incomplete received file not written to for 24 hours is deleted
            when a room next starts. Expired records are cleaned when the app
            runs its cleanup; this is not a promise of disk deletion while the
            site is closed. Browser storage can be evicted by the browser or
            operating system.
          </li>
        </Ul>

        {/* 8 */}
        <SectionHeading>8. Your Rights Under the GDPR</SectionHeading>
        <Para>Under the GDPR you have the right to:</Para>
        <Ul>
          <li>
            <strong>Access</strong> (Art. 15): request confirmation of whether
            we process your personal data and, if so, access a copy.
          </li>
          <li>
            <strong>Rectification</strong> (Art. 16): request correction of
            inaccurate personal data.
          </li>
          <li>
            <strong>Erasure</strong> (Art. 17): request deletion of personal
            data (&ldquo;right to be forgotten&rdquo;).
          </li>
          <li>
            <strong>Restriction of processing</strong> (Art. 18): request that
            we limit how we use your data.
          </li>
          <li>
            <strong>Data portability</strong> (Art. 20): receive your data in a
            structured, machine-readable format.
          </li>
          <li>
            <strong>Object</strong> (Art. 21): object to processing based on
            legitimate interests.
          </li>
          <li>
            <strong>Lodge a complaint</strong>: with your local EU supervisory
            authority if you believe your rights have been infringed.
          </li>
        </Ul>
        <Para>
          Our servers keep no identity keys or room membership. What they do
          keep, and for how long, is described above. If you wish to exercise
          any right, please contact us at{" "}
          <Link
            href='mailto:privacy@p2party.com'
            className='text-orange-600 underline dark:text-orange-400'
          >
            privacy@p2party.com
          </Link>
          .
        </Para>

        {/* 9 */}
        <SectionHeading>9. Data Security</SectionHeading>
        <Para>We employ the following security measures:</Para>
        <Ul>
          <li>
            End-to-end encryption of live texts and files, sealed separately for
            each recipient with AES-256-GCM under a content key from a
            single-use X25519, ML-KEM-1024 and HQC category-5 prekey of that
            recipient. Each link between two browsers is encrypted with
            ChaCha20-Poly1305 after a handshake that mixes X25519 and
            ML-KEM-1024, with peer authentication under the signing algorithm
            each participant selected. The blind introduction uses a temporary
            Ed25519 identity.
          </li>
          <li>
            Live texts and file pieces fill fixed 65,490-byte cells, so the size
            of a cell tells an observer nothing about the size of what is inside
            it. Other records on a link, such as receipts and key batches, are
            not padded.
          </li>
          <li>
            Browsers reach the signaling service and blind stores using TLS 1.3
            only. Those servers prefer the hybrid X25519MLKEM768 but also accept
            X25519. The classical fallback does not provide post-quantum
            protection at the TLS layer. Their certificates are classical ECDSA
            P-384. TURN over TLS uses TLS 1.3 with classical X25519. STUN itself
            is a stateless UDP protocol and is not encrypted; it reflects your
            public address back to you and carries nothing else.
          </li>
          <li>
            Section 3.4 describes when someone could show a person joining with
            words a room of their own. The signaling database holds only the
            records described in section 3.1.
          </li>
          <li>
            The signaling and address discovery hosts run on Hetzner in the EU.
            Static web content is delivered through Cloudflare. Visitor HTTPS
            does not authenticate the documented HTTP hop from S3 to Cloudflare;
            see the <Link href='/security/'>security guide</Link>.
          </li>
        </Ul>
        <Para>
          What these measures do <em>not</em> do is equally worth stating.
          Uniform cells hide the length of a live message; they do not hide that
          cells were sent, how many, or when, and rooms send no cover traffic on
          a schedule. We do not claim resistance to traffic analysis, and we
          will not until there is a published measurement to point at. The
          protocol has also not had an independent third-party security audit.
        </Para>

        {/* 10 */}
        <SectionHeading>10. Children&rsquo;s Privacy</SectionHeading>
        <Para>
          The Service is not directed at children under the age of 16. We do not
          knowingly collect personal data from children. If you believe a child
          has provided personal data through the Service, please contact us and
          we will take steps to delete it.
        </Para>

        {/* 11 */}
        <SectionHeading>
          11. Data Protection Impact Assessment (DPIA)
        </SectionHeading>
        <Para>
          In accordance with Article 35 of the GDPR, we have conducted a Data
          Protection Impact Assessment for the Service. The assessment concluded
          that the processing carried out by p2party presents a low risk to the
          rights and freedoms of data subjects because:
        </Para>
        <Ul>
          <li>
            The signaling server processes only what it needs to relay the first
            exchange into a room: a keyed hash of each open way in, connection
            addresses, and the sizes and timing of encrypted frames. It holds no
            member list and no identity keys.
          </li>
          <li>
            All user-generated content (messages, files) is end-to-end
            encrypted, sealed separately for each recipient. Peers exchange
            encrypted traffic directly, or through the limited relay described
            in section 3.3. Section 3.4 describes offline storage and explains
            the one case in which a person joining could be shown a room that is
            not the real one.
          </li>
          <li>
            Peer identities are pseudonymous. They are cryptographic public
            keys, not names, and we ask for nothing that ties one to a person. A
            room key is made for each room, and its members recognise it when
            you return to that room. Our servers do not receive it.
          </li>
          <li>
            The signaling access log masks addresses to IPv4 /24 or IPv6 /48.
            Production rotates it by size (500 MB) and keeps up to five rolled
            files with a 30-day age limit. The active file can contain older
            entries if it has not reached that size.
          </li>
          <li>
            Signaling and address discovery infrastructure is hosted in the
            European Union. Website delivery is described in section 6.
          </li>
        </Ul>
        <Para>
          A copy of the full DPIA is available upon request by contacting{" "}
          <Link
            href='mailto:privacy@p2party.com'
            className='text-orange-600 underline dark:text-orange-400'
          >
            privacy@p2party.com
          </Link>
          .
        </Para>

        {/* 12 */}
        <SectionHeading>12. Changes to This Policy</SectionHeading>
        <Para>
          We may update this Privacy Policy from time to time. Material changes
          will be communicated by updating the &ldquo;Last updated&rdquo; date
          at the top of this page. We encourage you to review this page
          periodically. Continued use of the Service after changes constitutes
          acceptance of the updated policy.
        </Para>

        {/* 13 */}
        <SectionHeading>13. Contact Us</SectionHeading>
        <Para>
          If you have questions, concerns, or requests regarding this Privacy
          Policy or your personal data, please contact us at:
        </Para>
        <Para>
          the operator of p2party
          <br />
          Email:{" "}
          <Link
            href='mailto:privacy@p2party.com'
            className='text-orange-600 underline dark:text-orange-400'
          >
            privacy@p2party.com
          </Link>
        </Para>

        {/* Back link */}
        <div className='mt-12 mb-8'>
          <Link
            href='/'
            className='text-sm font-medium text-orange-600 hover:text-orange-700 dark:text-orange-400 dark:hover:text-orange-300'
          >
            &larr; Back to p2party
          </Link>
        </div>
      </article>
    </LegalDocument>
  );
};

export default PrivacyPage;
