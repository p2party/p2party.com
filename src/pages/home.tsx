"use client";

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
import { Button } from "../components/button";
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
    body: "Choose Create a room and give it a name, such as Friday book club. Later, type that name on this device to return.",
  },
  {
    title: "Invite someone",
    body: "Send the private link or show its QR code. In a standard room you can also share 24 invite words. Anyone with the invitation can join.",
  },
  {
    title: "Talk and send files",
    body: "When both browsers are online, pick a file or send a message. Choose Relay only in Connection if you want to keep your IP address private from peers.",
  },
];

const HomePage = () => {
  const [roomSetupOpen, setRoomSetupOpen] = useState(false);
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
    <main className='relative flex w-full flex-col items-center px-6'>
      {/* Hero */}
      <div className='relative grid w-full max-w-6xl grid-cols-1 items-center gap-6 pt-8 pb-10 sm:gap-8 sm:pt-14 sm:pb-14 md:grid-cols-2 md:gap-x-10 lg:gap-x-12'>
        {/*
          Headline, what p2party is and the button that starts a room, in one
          column, so a phone shows all three before the demonstration.
        */}
        <div className='flex flex-col items-center text-center md:col-start-1 md:row-start-1 md:items-start md:text-left'>
          {/*
            No nowrap: at 375px -- an iPhone SE, not a hypothetical -- the
            eyebrow ran past its own border and the last word was sliced in
            half. Left to wrap it stays inside the box on small screens and is
            still one line everywhere it fits, which is 414px up.
          */}
          <span className='animate-fade-in mb-4 inline-flex max-w-full items-center gap-2 border-2 border-zinc-950 px-2 py-1 font-mono text-[10px] font-bold tracking-[0.1em] text-zinc-950 uppercase sm:px-3 sm:text-xs sm:tracking-[0.18em] md:text-[10px] md:tracking-[0.08em] lg:text-xs lg:tracking-[0.18em] dark:border-zinc-200 dark:text-white'>
            <span className='bg-darkOrange inline-block size-1.5 shrink-0' />
            no accounts · peer-to-peer · no cloud storage
          </span>
          {/*
            Two rows, always. Left to itself the headline rewraps by width --
            four rows on a narrow phone, three on a tablet -- and the slogan
            stops reading as one line answered by another. Each half is its own
            nowrap block so the break is ours, and the smallest step is a clamp
            rather than a fixed size so "Privacy That" scales with the viewport
            instead of overflowing it.
          */}
          <h1 className='animate-fade-in text-[clamp(1.75rem,11vw,2.25rem)] leading-[1.05] font-black tracking-[-0.055em] text-zinc-950 sm:text-5xl lg:text-6xl dark:text-white'>
            <span className='block whitespace-nowrap'>Privacy That</span>
            <span className='block whitespace-nowrap text-orange-600 dark:text-orange-500'>
              Fights Back
            </span>
          </h1>
          <p className='animate-slide-up mt-4 max-w-lg text-lg leading-relaxed text-zinc-600 dark:text-zinc-300'>
            Chat and send files straight from your browser, for free and without
            an account.
          </p>

          <div className='home-room-entry mt-6 w-full text-left'>
            <RoomEntry />
            <div className='home-room-links'>
              <Button
                onClick={() => setRoomSetupOpen(true)}
                onPointerEnter={aboutToMakeRoom}
                onFocus={aboutToMakeRoom}
                onTouchStart={aboutToMakeRoom}
                outline
              >
                Create a room
              </Button>
              <Link href='/rooms/'>
                Your rooms
                {roomCount
                  ? ` (${roomCount > 99 ? "99+" : String(roomCount)})`
                  : ""}
              </Link>
            </div>
          </div>
        </div>
        {/* Visual: a looping demonstration of one message on the wire */}
        <div className='flex justify-center md:col-start-2 md:row-start-1 md:justify-end md:self-center'>
          <HeroDemo />
        </div>
      </div>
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
              <strong>Private rooms anyone can open.</strong> Share one invite
              to bring people together. Messages and files stay encrypted
              between participants.
            </li>
            <li>
              <strong>Connections that recover.</strong> Peers can resume a
              prepared file transfer after a browser reloads.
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
