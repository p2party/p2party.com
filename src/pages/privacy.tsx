import { Link } from "../components/link";
import { LegalDocument, SectionHeading } from "../components/LegalDocument";

const Para = ({ children }: { children: React.ReactNode }) => (
  <p className='mb-4 text-base/7 text-zinc-600 dark:text-zinc-300'>
    {children}
  </p>
);

const Ul = ({ children }: { children: React.ReactNode }) => (
  <ul className='mb-4 list-disc space-y-1.5 pl-6 text-base/7 text-zinc-600 dark:text-zinc-300'>
    {children}
  </ul>
);

const PrivacyPage = () => {
  return (
    <LegalDocument title='Privacy Policy' updated='2026-12-05'>
      <article className='site-paper site-article-column blog-prose'>
        {/* 1 */}
        <SectionHeading>1. Introduction</SectionHeading>
        <Para>
          This Privacy Policy explains how the operator of p2party
          (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;) handles
          information when you use the p2party platform (the
          &ldquo;Service&rdquo;) to create peer-to-peer (P2P) mesh networks for
          real-time text and file communication. We are committed to protecting
          your privacy and complying with the General Data Protection Regulation
          (EU) 2016/679 (&ldquo;GDPR&rdquo;), the ePrivacy Directive 2002/58/EC,
          and all other applicable European Union data-protection legislation.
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
          Our WebSocket-based signaling server introduces peers to one another.
          WebRTC Session Description Protocol (SDP) offers, answers, and ICE
          candidates are forwarded between two connected peers and are not
          written to the database, except as the short-lived cross-process
          routing rows described below.
        </Para>
        <Para>
          The server keeps a PostgreSQL database on the same EU infrastructure
          for stable identity and room membership. Each open connection belongs
          to one signaling worker. Workers use this database to find the current
          owner and route messages between connections.
        </Para>
        <Ul>
          <li>
            <strong>One row per identity:</strong> your chat signing identifier
            (an Ed25519 public key or a post-quantum suite and public-key
            fingerprint), the time it was first seen and last seen, and which
            server process currently holds its socket. Disconnecting clears the
            current owner. The row retains its last connection generation so the
            server can identify the right departure. Reconnecting with the same
            key reuses the row. New identity rows are created only after the
            client proves possession of the key. During a post-quantum login,
            the browser sends the public signing key and a signature on a fresh
            challenge. The server verifies both against the stored identifier.
            Recovery words and private signing keys stay on your device.
          </li>
          <li>
            <strong>One row per room:</strong> the room identifier and the
            identities that belong to it. With signaling v5, your browser
            computes the identifier by hashing the invitation capability with
            SHA-512. For a new room, your browser derives the capability from
            its shared two-word name and four secret words. The signaling
            service receives the locator. Someone who knows the room name and
            sees this locator can test guesses offline, paying the Argon2id cost
            for each guess. Your browser sends the identifier when you join or
            leave. An acknowledged room leave removes that membership. Closing
            the tab can leave you listed. The server also expires inactive
            identities and their memberships as described in section 7.
          </li>
          <li>
            <strong>Short-lived routing rows:</strong> a signal addressed to a
            peer whose socket is held by another server process. The receiving
            process deletes the row as soon as it has delivered the signal.
          </li>
        </Ul>
        <Para>
          The server sends a ping every 10 seconds and closes a socket that has
          not answered within 5 seconds. Other online members can receive a
          notification when you leave or when your last signaling socket closes.
          These notifications reveal the timing of your presence.
        </Para>
        <Para>
          What this means in practice: the operator of the signaling service can
          see which identity keys are in which room, and when they connect and
          disconnect. It does not see the content of what you send unless it
          acts dishonestly, as section 3.4 describes. Comparing safety numbers,
          a number you and the other person read to each other in person or on a
          call, checks for that only in the session in which you compare, and
          the app does not warn you about an unfamiliar key by default. After
          comparing, you can save the contact and enable &ldquo;Connect only
          with known peers&rdquo; in room settings to refuse keys outside your
          saved contacts. This describes a named room. A guest opening a
          member-kept private link skips named-room signaling. Section 3.8
          explains what the introduction operator can still observe.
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
          Your browser sends messages, files and voice over WebRTC to connected
          peers. Those peers can see your network address. In a peer-hosted
          group a participating member can forward group traffic. If your
          network prevents a direct connection to any eligible peer, delivery
          waits until one is reachable.
        </Para>
        <Para>
          In an ordinary named room, a failed direct attempt can use the
          selected operator’s TURN relay for encrypted messages and files up to
          1 MiB. The relay sees the connection addresses, timing and traffic
          volume. Both browsers keep trying to connect directly and return the
          grant when they confirm direct delivery. Larger files and rooms with
          scheduled traffic wait for a direct path.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.4 Communication Content
        </h3>
        <Para>
          Text messages and files are transmitted between peers over WebRTC data
          channels. Before either side can send anything, the two browsers run a
          handshake that combines an interactive Diffie-Hellman exchange over
          X25519 with a post-quantum ML-KEM exchange, and mixes both into one
          key. An Ed25519 identity signs its X25519 public key. An ML-DSA or
          SLH-DSA identity signs a proof bound to this particular handshake.
          Each browser checks the proof for the peer identity it received. After
          the handshake, every message is sealed with ChaCha20-Poly1305 under
          its own key from a per-peer Double Ratchet, and split into fixed-size
          65,490-byte cells that are padded to full whatever the payload was.
          Your peers store the conversation on their devices. A network observer
          cannot read its content. Each browser gets the other&rsquo;s identity
          key through the signaling service, so a dishonest operator of that
          service could give two people keys of its own and read what they send.
          Comparing safety numbers in the app&rsquo;s Verify identity dialog
          shows whether this happened in the session in which you compare. It
          cannot undo what was read before, and the app does not warn you about
          an unfamiliar key by default. To restrict later connections to saved
          keys, enable &ldquo;Connect only with known peers&rdquo; in that room
          after saving the verified contact.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.5 Local Browser Storage
        </h3>
        <Para>
          The Service uses your browser&rsquo;s IndexedDB &mdash; and, where
          your browser supports it, the Origin Private File System for large
          received files &mdash; to hold your long-term identity keys, your
          saved rooms and their invite links, your address book and blacklist,
          the ratchet state for each peer you have talked to, and your message
          history, received file data and prepared pending sends. This data
          stays on your device. It is never uploaded, and you can clear it at
          any time through your browser settings.
        </Para>
        <Para>
          A name-only link or QR code fills in the room name. The four PIN words
          are entered on the device and held in the tab for sharing. The browser
          saves the name and its local reference. After a reload it asks for the
          PIN words again.
        </Para>
        <Para>
          Once you join a room, its invitation link leaves the address bar, the
          tab&rsquo;s title and the tab&rsquo;s Back and Forward list, but your
          browser&rsquo;s own history, and any history sync you use, still
          records the link you first opened, which no website can remove.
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
          it is gone, and nobody &mdash; including us &mdash; can recover it.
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
          The Hazel wallet&rsquo;s &ldquo;Check for payments&rdquo;, the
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
          guest to choose Connect. A member-kept room asks for Join on an
          unfamiliar invitation. Returning with an invitation this browser
          already authenticated can start discovery when its link opens. Once
          discovery starts, the browser contacts the selected stores. Each
          operator can see your IP address, request times, traffic volume and
          the encrypted objects you submit. Each operator controls its own
          retention and logging. The secret in the invitation fragment stays in
          the browsers. Anyone you share it with can try to join. A private room
          prefers a separate signed address lookup. The Join screen names the
          operator. A browser that has already contacted its introduction
          operator for this join may also use that operator’s lookup. A browser
          that joins through members skips the operator it bypassed. The lookup
          sees an address and request time. With an HTTPS proxy or split-tunnel
          VPN this can be a different public address from the one seen during
          the introduction. Rooms can disable lookup. A peer you connect to
          directly can see your network address. Chat text stays with the
          participants.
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
          the contents of the chat stay with the two browsers. You can also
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
          registers no named room membership with the signaling server and makes
          no ledger entry. Your browser contacts the volunteer without using an
          address lookup. Once you receive a room invitation, its lookup policy
          applies to the room connection. Share the invitation, reply and
          contact codes through private channels you trust.
        </Para>

        <h3 className='mt-6 mb-2 text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
          3.10 Peer-hosted groups
        </h3>
        <Para>
          Members keep the signed group roster on their devices. The part of a
          room link after the hash stays in the browser, so this website does
          not learn which room a link is for. Until you tap Join, opening a room
          link requests the same files from this website as any other visit to
          the room page. A words-and-PIN invitation opens a different page, and
          after Join each kind of room fetches code the other does not. From the
          files it serves, this website can therefore tell which kind of room a
          visitor joined, though not which room. The servers each kind contacts
          also differ: a words-and-PIN room connects to our signaling server
          (section 3.1), and a room link to the stores of section 3.8, so each
          of those knows which kind of room it serves. Each guest connects to
          the person managing invitations. Other members can connect directly,
          including to prepare a successor. Direct peers may see one another’s
          network addresses. A guest can restrict address sharing to their
          inviter before joining. Each message and attachment is sealed
          separately for every recipient, and a forwarding coordinator can open
          only what is addressed to it. Every message is addressed to all
          members when it is sent, so the coordinator, as a member, can read
          group messages and attachments. It also sees who sends to whom, sizes
          and timing. Once admitted, a guest receives the signed roster history,
          including past members’ group keys and display names. The peer-hosted
          group creates no signaling registration. A host in a named room keeps
          their named registration. Joining through a hosted introduction lets
          the booking gateway associate the two check-ins. The stores see IP
          addresses and timing. In the saved client, participants can carry the
          offer and reply themselves. The saved client starts with internet
          lookup off. A same-tab refresh can restore membership and local
          messages for 15 minutes after activity. Hosted private links enable
          automatic recovery. Two previously connected members can use the
          stores again to restore a lost connection. You can turn it off in
          peer-hosted group settings. Messages and resumable file parts are kept
          in browser storage. Leaving clears the local copy. Expired records are
          removed when group storage next opens.
        </Para>

        {/* 4 */}
        <SectionHeading>
          4. Legal Basis for Processing (Art. 6 GDPR)
        </SectionHeading>
        <Para>
          Where we process personal data (IP addresses during STUN lookups, and
          the identity public keys and room membership held by the signaling
          server), the legal basis is:
        </Para>
        <Ul>
          <li>
            <strong>Art. 6(1)(b) — Performance of a contract:</strong>{" "}
            processing is necessary to provide the Service you requested
            (establishing peer-to-peer connections).
          </li>
          <li>
            <strong>Art. 6(1)(f) — Legitimate interest:</strong> short-lived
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
            We may disclose data only if required by a binding legal obligation
            under EU or member-state law (e.g., court order, law-enforcement
            request). We hold no communication content at all, so it cannot be
            disclosed. What the signaling database does hold, and therefore what
            such a request could reach, is described in section 3.1: identity
            public keys, first-seen and last-seen times, and which identities
            are members of which room hash.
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
            return-key digest and timestamps. A named grant includes an account
            digest and counts toward its hourly limit for one hour after issue,
            even if returned early. A grant lasts at most 15 minutes. The
            operator sweeps expired records once a minute in bounded batches.
          </li>
          <li>
            <strong>Signaling traffic (SDP, ICE candidates):</strong> forwarded
            between peers and not written to the database, except as the
            short-lived cross-process routing rows, which are deleted as soon as
            the signal is delivered.
          </li>
          <li>
            <strong>Signaling database rows:</strong> the identity row and the
            room-hash membership described in section 3.1 outlive a disconnect.
            An acknowledged leave removes that room membership. The public
            server expires offline identities and their memberships after 90
            days since the most recent creation, authentication or disconnect.
            When the table is full of recent identities, a newcomer is asked to
            retry. You can authenticate again with the same key and rejoin using
            the invitation. Empty rooms become eligible for cleanup after 24
            hours without an update.
          </li>
          <li>
            <strong>Optional public testnet:</strong> if you submit a native
            transfer to P2Party Hazel, its signed transfer and receipt become
            part of the public ledger history. Anyone can read and copy those
            records. Leaving a room or purging a device has no effect on that
            history. Chatting and exchanging files do not require a wallet.
          </li>
          <li>
            <strong>STUN data:</strong> not stored at all (stateless protocol).
          </li>
          <li>
            <strong>Communication content.</strong> Messages and files travel
            over encrypted peer connections. The hosted stores carry
            introduction records.
          </li>
          <li>
            <strong>Browser-local data:</strong> identities, saved rooms,
            received content and contacts persist until you delete them or clear
            site data. Prepared pending sends expire after 24 hours and are no
            longer retryable. Expired records are cleaned when the app runs its
            cleanup; this is not a promise of disk deletion while the site is
            closed. Cancellation and completion also remove pending sends.
            Browser storage can be evicted by the browser or operating system.
          </li>
        </Ul>

        {/* 8 */}
        <SectionHeading>8. Your Rights Under the GDPR</SectionHeading>
        <Para>Under the GDPR you have the right to:</Para>
        <Ul>
          <li>
            <strong>Access</strong> (Art. 15) — request confirmation of whether
            we process your personal data and, if so, access a copy.
          </li>
          <li>
            <strong>Rectification</strong> (Art. 16) — request correction of
            inaccurate personal data.
          </li>
          <li>
            <strong>Erasure</strong> (Art. 17) — request deletion of personal
            data (&ldquo;right to be forgotten&rdquo;).
          </li>
          <li>
            <strong>Restriction of processing</strong> (Art. 18) — request that
            we limit how we use your data.
          </li>
          <li>
            <strong>Data portability</strong> (Art. 20) — receive your data in a
            structured, machine-readable format.
          </li>
          <li>
            <strong>Object</strong> (Art. 21) — object to processing based on
            legitimate interests.
          </li>
          <li>
            <strong>Lodge a complaint</strong> — with your local EU supervisory
            authority if you believe your rights have been infringed.
          </li>
        </Ul>
        <Para>
          Identity public keys and room membership persist as described above;
          they are not merely ephemeral session data. If you wish to exercise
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
            End-to-end encryption of all user communications with
            ChaCha20-Poly1305, under per-message keys from a per-peer Double
            Ratchet, established by a handshake that mixes X25519 and ML-KEM,
            with peer authentication under the signing algorithm each
            participant selected. In a named room each message or file also uses
            a fresh ML-KEM-1024 and HQC category-5 exchange with each recipient.
            The blind introduction uses a temporary Ed25519 identity.
          </li>
          <li>
            Every message is split into fixed 65,490-byte cells, with the real
            bytes at a random offset and the rest filled with random padding, so
            the size of a cell tells an observer nothing about the size of what
            is inside it.
          </li>
          <li>
            Browsers reach the signaling service and blind stores using TLS 1.3
            with the post-quantum hybrid key exchange X25519MLKEM768, which
            those servers require. Their certificates are classical ECDSA P-384.
            TURN over TLS uses TLS 1.3 with classical X25519. STUN itself is a
            stateless UDP protocol and is not encrypted; it reflects your public
            address back to you and carries nothing else.
          </li>
          <li>
            A dishonest signaling operator could substitute identity keys as
            described in section 3.4. The signaling database holds the records
            described in section 3.1.
          </li>
          <li>
            The signaling and address discovery hosts run on Hetzner in the EU.
            Static web content is delivered through Cloudflare.
          </li>
        </Ul>
        <Para>
          What these measures do <em>not</em> do is equally worth stating.
          Uniform cells hide the length of a message; they do not hide that
          cells were sent, how many, or when. A room can be created with a
          scheduled cover policy, in which every peer emits cells on a fixed
          rhythm whether or not it has anything to send &mdash; that is timing
          cover, and we have measured it over a loopback connection only. We do
          not claim resistance to traffic analysis, and we will not until there
          is a published measurement to point at. The protocol has also not had
          an independent third-party security audit.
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
            The signaling server processes only the data required to establish
            peer-to-peer connections: identity public keys, the hash of a room
            capability, and WebRTC signaling metadata.
          </li>
          <li>
            All user-generated content (messages, files) is end-to-end encrypted
            with ChaCha20-Poly1305. Peers can exchange encrypted traffic
            directly or use the limited relay described in section 3.3. Section
            3.4 explains how a signaling operator could impersonate a peer.
          </li>
          <li>
            Peer identities are pseudonymous. They are cryptographic public
            keys, not names, and we ask for nothing that ties one to a person.
            They are not, however, per-session throwaways: the same browser
            profile presents the same identity key every time, and the signaling
            database recognises it as the same peer.
          </li>
          <li>
            As a deployment commitment rather than a property of the published
            source: we configure our servers so that logs are IP-anonymised
            (last octet masked) and retained for no more than 30 days.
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
