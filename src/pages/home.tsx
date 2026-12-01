"use client";

import { useHydrated } from "../hooks/useHydrated";
import { useInvitedRoomName } from "../hooks/useInvitedRoomName";
import { BLIND_CHAT_PATH } from "../lib/blindChatRoute";
import { openPrivateGroupHost } from "../lib/openPrivateGroup";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  lazy,
  Suspense,
} from "react";

import { documentHref } from "../lib/nativeShell";
import { releases } from "../lib/releases";
import { RoomEntry } from "../components/RoomEntry";
import { ArrowUpRightIcon, ChevronDownIcon } from "@heroicons/react/20/solid";
import { Link } from "../components/link";
import HeroDemo from "../components/custom/HeroDemo";
import { prefetchCryptoModule } from "../protocol/wasm";
import { prefetchRoute } from "../lib/routePrefetch";
import {
  onSavedRoomCount,
  readSavedRoomCount,
  writeSavedRoomCount,
} from "../lib/savedRoomCount";

const RoomSetupAlert = lazy(() => import("../components/RoomSetupAlert"));

const roomSteps = [
  {
    title: "Name your room",
    body: "Use the suggested two-word name or type your own. Your browser generates a four-word PIN.",
  },
  {
    title: "Invite someone",
    body: "Choose Copy invite and send it privately. Your guest opens the link and enters the four PIN words. You can also read the name and PIN aloud.",
  },
  {
    title: "Talk and send files",
    body: "When both browsers are online, pick a file or send a message. Choose Relay only in Connection if you want to keep your IP address private from peers.",
  },
];

const HomePage = () => {
  const hydrated = useHydrated();
  const invitedName = useInvitedRoomName();
  const [roomSetupOpen, setRoomSetupOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  // Pointing at or focusing the button that makes a room fetches what making
  // one needs: the room's code, with the SDK that loads the cryptography
  // module, and the module itself. Nothing of it runs until the room opens.
  const aboutToMakeRoom = () => {
    prefetchRoute("/r");
    prefetchCryptoModule();
  };
  const roomCount = useSyncExternalStore(
    onSavedRoomCount,
    readSavedRoomCount,
    () => null,
  );
  useEffect(() => {
    // Older installations have an identity marker but no cached count.
    try {
      if (
        readSavedRoomCount() !== null ||
        localStorage.getItem("peerId") === null
      )
        return;
    } catch {
      return;
    }
    let current = true;
    void import("../protocol/sdk")
      .then(({ default: sdk }) => sdk.getAllExistingRooms())
      .then((rooms) => {
        if (current) writeSavedRoomCount(rooms.length);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  return (
    <main className='home-page'>
      <section className='home-hero' aria-labelledby='home-title'>
        <div className='home-hero-copy'>
          <h1 id='home-title'>
            Privacy that <span>fights back.</span>
          </h1>
          <p className='home-hero-intro'>
            Share a room name and PIN to chat and send files between browsers. A{" "}
            <a href='/protocol/#how-browsers-agree-on-keys'>
              hybrid post-quantum handshake
            </a>{" "}
            protects the connection. After a disconnect, your browsers{" "}
            <a href='/protocol/#how-file-transfers-resume'>
              resend only the missing chunks
            </a>
            . No account needed.
          </p>
          <div className='home-actions'>
            <button
              type='button'
              className='home-create'
              disabled={!hydrated}
              onClick={() => setRoomSetupOpen(true)}
              onPointerEnter={aboutToMakeRoom}
              onFocus={aboutToMakeRoom}
              onTouchStart={aboutToMakeRoom}
            >
              Create a room <ArrowUpRightIcon aria-hidden='true' />
            </button>
            <button
              type='button'
              className='home-join'
              disabled={!hydrated}
              aria-expanded={joinOpen}
              aria-controls='home-join-form'
              onClick={() => setJoinOpen(!joinOpen)}
            >
              Join a room <ChevronDownIcon aria-hidden='true' />
            </button>
          </div>
          <div
            id='home-join-form'
            className='home-join-form'
            hidden={!joinOpen}
          >
            {joinOpen && (
              <RoomEntry key={invitedName} invitedName={invitedName} />
            )}
          </div>
          {roomCount !== null && roomCount > 0 && (
            <Link href='/rooms/' className='home-return'>
              Your rooms ({roomCount > 99 ? "99+" : String(roomCount)})
            </Link>
          )}
        </div>
        <HeroDemo />
        <div
          role='group'
          className='home-protocols'
          aria-label='More ways to use p2party'
        >
          <button
            type='button'
            disabled={!hydrated}
            onClick={() => openPrivateGroupHost(false)}
            aria-labelledby='home-private-group-action'
            aria-describedby='home-private-group-summary'
          >
            <span>Peer-hosted rooms</span>
            <strong id='home-private-group-action'>Host a private group</strong>
            <span
              className='home-feature-description'
              id='home-private-group-summary'
            >
              Chat, send files and record voice messages. The member list stays
              on your devices.
            </span>
            <ArrowUpRightIcon aria-hidden='true' />
          </button>
          <a href={BLIND_CHAT_PATH}>
            <span>One-to-one text</span>
            <strong>Start a blind chat</strong>
            <p>
              Share one link and connect while you’re both online. Two servers
              introduce you without a room name.
            </p>
            <ArrowUpRightIcon aria-hidden='true' />
          </a>
          <a href='/explorer/testnet/'>
            <span>Hazel public testnet</span>
            <strong>Explore Hazel payments</strong>
            <p>
              Look up a transfer and check its receipt against the public
              ledger.
            </p>
            <ArrowUpRightIcon aria-hidden='true' />
          </a>
        </div>
      </section>
      <Suspense>
        {/* Mounted on demand: the chunk (and the SDK it needs to make a room)
            is fetched when someone actually asks for a room, not on the chance
            that they might. */}
        {roomSetupOpen && (
          <RoomSetupAlert isOpen={roomSetupOpen} setIsOpen={setRoomSetupOpen} />
        )}
      </Suspense>
      <div className='home-purpose mb-14 w-full max-w-6xl'>
        <section aria-labelledby='home-goals'>
          <h2 id='home-goals'>What we’re building</h2>
          <ul>
            <li>
              <strong>A fresh key for each message.</strong> Each pair of
              browsers advances its own Double Ratchet as the conversation moves
              between them.
            </li>
            <li>
              <strong>Files you can verify.</strong> The recipient checks each
              chunk against the file’s Merkle root and the sender can retry
              missing chunks.
            </li>
            <li>
              <strong>Tools anyone can build with.</strong> Use the open-source
              SDK to bring the same rooms and transfers into another app.
            </li>
          </ul>
        </section>
        <section aria-labelledby='home-economy'>
          <h2 id='home-economy'>The economy we’re testing</h2>
          <div>
            <ul>
              <li>
                <strong>Buy a route.</strong> Choose how much to spend on a file
                delivery, even when it takes several relays to reach a friend.
              </li>
              <li>
                <strong>Earn by carrying traffic.</strong> People who opt in to
                forward encrypted data could earn P2PARTY for the part they
                deliver.
              </li>
              <li>
                <strong>Sponsor a room.</strong> A community could cover its
                members’ connection costs. Guests would still join with an
                invite.
              </li>
            </ul>
            <p>
              Relay payments are a local experiment. Hazel is the public
              testnet.{" "}
              <a href={documentHref("/whitepaper/")}>
                Read the economic design
              </a>{" "}
              · <a href={documentHref("/explorer/testnet/")}>Explore Hazel</a> ·{" "}
              <a href={documentHref("/wallet/")}>Open wallet</a>
            </p>
          </div>
        </section>
        <section aria-labelledby='home-voting'>
          <h2 id='home-voting'>Voting and delegation</h2>
          <div>
            <ul>
              <li>
                <strong>Decide together.</strong> A cooperative could give each
                member a vote on which project to fund, regardless of their
                P2PARTY balance.
              </li>
              <li>
                <strong>Choose a delegate.</strong> Members could entrust
                someone with their voting power and take it back under the
                proposal’s rules.
              </li>
              <li>
                <strong>Check the result.</strong> A public record would let
                members check how voting power moved and whether the tally
                counted each eligible unit once.
              </li>
            </ul>
            <p>
              The commitment scheme is published. Community ballots are a
              proposed use of the ledger.{" "}
              <a href={documentHref("/protocol/#voting-and-delegation")}>
                Explore the voting design
              </a>
            </p>
          </div>
        </section>
      </div>
      <section className='home-room-guide' aria-labelledby='meet-in-a-room'>
        <h2 id='meet-in-a-room'>How to meet in a room</h2>
        <ol aria-label='How to use p2party'>
          {roomSteps.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>
        <details>
          <summary>What has been tested?</summary>
          <div>
            <h3>File transfers</h3>
            <p>
              Rooms accept files up to 10 GiB. If the sender reloads after the
              file is prepared, the transfer can continue from where it stopped.
              Tested so far: 64 MiB on our own test setup, 32 KiB on the public
              service.
            </p>
          </div>
          <p>
            Rooms are tested automatically in Chromium. This site runs SDK{" "}
            {releases.sdk.version} and signaling server{" "}
            {releases.signaling.server}.
          </p>
          <p>
            <Link href='/blog/rooms-after-signaling-v5/'>
              Read the room tests
            </Link>{" "}
            · <Link href='/roadmap/'>See what’s live and what comes next</Link>
          </p>
        </details>
      </section>
    </main>
  );
};

export default HomePage;
