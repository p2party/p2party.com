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
import { capabilitiesIn } from "../lib/status";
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

const features = [
  {
    icon: (
      // Two endpoints and the sealed line between them: a mesh edge, not a padlock.
      <svg
        xmlns='http://www.w3.org/2000/svg'
        viewBox='0 0 24 24'
        fill='none'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='square'
        className='size-6'
      >
        <rect x='2' y='8' width='7' height='8' />
        <rect x='15' y='8' width='7' height='8' />
        <path d='M9 12h6' />
      </svg>
    ),
    title: "Hybrid Key Exchange",
    desc: "Every pair of browsers runs an interactive 3DH plus a room-fixed ML-KEM-512/768/1024 exchange, mixes both into one key, and hands it to a per-peer Double Ratchet. Ed25519 identities cross-sign each side's X25519 key, and three chained confirmation flights bind the transcript. Messages never touch the signaling server.",
  },
  {
    icon: (
      // Four nodes with every pair joined: the actual topology, n(n-1)/2 edges.
      <svg
        xmlns='http://www.w3.org/2000/svg'
        viewBox='0 0 24 24'
        fill='none'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='square'
        className='size-6'
      >
        <path d='M5 5h14M5 19h14M5 5v14M19 5v14M5 5l14 14M19 5L5 19' />
        <rect x='2' y='2' width='6' height='6' fill='currentColor' />
        <rect x='16' y='2' width='6' height='6' fill='currentColor' />
        <rect x='2' y='16' width='6' height='6' fill='currentColor' />
        <rect x='16' y='16' width='6' height='6' fill='currentColor' />
      </svg>
    ),
    title: "Peer-to-Peer Mesh",
    desc: "Peers discover each other through a lightweight signaling server, then use WebRTC. Connections are direct when possible; a TURN relay carries encrypted traffic when needed.",
  },
  {
    icon: (
      // Identical cells, one carrying payload. The wire cannot tell which.
      <svg
        xmlns='http://www.w3.org/2000/svg'
        viewBox='0 0 24 24'
        fill='none'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='square'
        className='size-6'
      >
        <rect x='2' y='2' width='9' height='9' />
        <rect x='13' y='2' width='9' height='9' />
        <rect x='2' y='13' width='9' height='9' />
        <rect x='13' y='13' width='9' height='9' fill='currentColor' />
      </svg>
    ),
    title: "Uniform Cells",
    desc: "Every message is split into 65,490-byte cells and padded to full, so a 9-byte reply and a 60 KiB photo produce the same-sized cell. The count and the timing of cells are still visible.",
  },
  {
    icon: (
      // A file split into equal chunks moving across: chunked, never uploaded.
      <svg
        xmlns='http://www.w3.org/2000/svg'
        viewBox='0 0 24 24'
        fill='none'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='square'
        className='size-6'
      >
        <rect x='2' y='4' width='7' height='16' />
        <rect x='12' y='5' width='3' height='3' fill='currentColor' />
        <rect x='12' y='11' width='3' height='3' fill='currentColor' />
        <rect x='12' y='17' width='3' height='3' fill='currentColor' />
        <path d='M18 6h4M18 12h4M18 18h4' />
      </svg>
    ),
    // The figures are the ones /blog/rooms-after-signaling-v5 reports. The
    // 10 GiB is the SDK's configured ceiling, not a measured transfer; "our
    // own test setup" is the local signaling server that post names.
    title: "Direct File Transfer",
    desc: "Files go straight from browser to browser and are never stored on a server. If the sender reloads after the file is prepared, the transfer can continue from where it stopped. Rooms accept files up to 10\u00a0GiB. Tested so far: 64\u00a0MiB on our own test setup, 32\u00a0KiB on the public service.",
  },
];

const steps = [
  {
    num: "01",
    title: "Chunk & Flood",
    body: "Your message is split into fixed-size 65,490-byte wire cells. Real bytes sit at randomized offsets and the remaining space is filled with cryptographic noise, so every emitted cell has the same outer size.",
  },
  {
    num: "02",
    title: "Ratchet & Scatter",
    body: "Each chunk is sealed with ChaCha20-Poly1305 under its own Double Ratchet message key, then emitted in a Fisher-Yates shuffled order, so cell 1 on the wire is not chunk 1 of your file. The room-fixed ML-KEM suite hardens the initial root, and classical X25519 stays in the mix as an independently understood second leg.",
  },
  {
    num: "03",
    title: "Verify & Reassemble",
    body: "The recipient decrypts each cell, checks its Merkle proof, and reassembles the payload. Immediate delivery is the default; a room can instead fix a timed cover schedule, which every peer then follows.",
  },
];

// The three things a first-time visitor does, in the words the room uses.
const threeSteps = [
  {
    title: "Start a room",
    body: "Press Generate Room. Your browser creates the room and its secret invite link. No account is needed.",
  },
  {
    title: "Send the link",
    body: "Copy the room\u2019s invite link and send it to the people you want to talk to. Anyone who has the link can join, so share it privately.",
  },
  {
    title: "Talk",
    body: "When they open the link, their browser connects to yours. Messages and files go between your browsers, end-to-end encrypted.",
  },
];

const results = [
  {
    title: "Messages and files over direct and relayed connections",
    body: "On the public service, two fresh pairs of browsers each exchanged a message and a 32 KiB file. The receivers reopened the stored message and checked every file byte. One pair connected directly, the other through a forced TURN relay.",
    href: "/blog/rooms-after-signaling-v5/",
  },
  {
    title: "Room recovery after a disconnect",
    body: "Three local browsers exchanged messages and recovered after a wrong PIN. Separate file tests recovered a missing chunk in a 16 MiB transfer and resumed a 64 MiB transfer after the sender reloaded.",
    href: "/blog/rooms-after-signaling-v5/",
  },
  {
    title: "A native testnet transfer through ethers and viem",
    body: "The signaling host also validates P2Party Hazel. Follow one test unit through two public receipts, first with ethers and ML-DSA-65, then with viem and SLH-DSA-SHA2-192s. One public operator orders transfers.",
    href: "/protocol/",
  },
  {
    title: "A faster rendezvous under delayed reads",
    body: "In a local two-browser timing study, reordering when browsers published to the stores saved about eight seconds when reads had an added 800 ms delay. Ordinary local reads showed no whole-window saving.",
    href: "/roadmap/",
  },
  {
    title:
      "What the new discrete-log and lattice papers mean for rooms and wallets",
    body: "We checked the November results against the curves and lattice parameters used here. Rooms still use classical identity signatures. Testnet wallets can also receive under a hash-based signing suite.",
    href: "/blog/ai-math-and-p2party-keys/",
  },
  {
    title: "Paying a route through several volunteers",
    body: "The local payer can find a route under a total cap. Two- and three-hop routes recovered after a volunteer dropped out and each successful volunteer received one test P2PARTY.",
    href: "/whitepaper/",
  },
  {
    title: "Four stake-backed processes agreed on two native spends",
    body: "Four local processes voted using bonded units and recovered the same state after a disconnect. In a separate test, two server workers checked all 259 v2 move cases. Public Hazel still uses one operator.",
    href: "/roadmap/",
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
            Open a private room with a link. Chat and send files straight from
            your browser, for free and without an account.
          </p>

          <div className='animate-slide-up mt-6 flex w-full flex-col items-stretch gap-3 sm:mt-7'>
            <div className='flex w-full flex-col gap-3 sm:flex-row'>
              <Button
                onClick={() => setRoomSetupOpen(true)}
                onPointerEnter={aboutToMakeRoom}
                onFocus={aboutToMakeRoom}
                onTouchStart={aboutToMakeRoom}
                color='orange'
                className='shadow-brutal-sm flex-1 rounded-none border-2 border-zinc-950 px-8 py-3 text-lg font-semibold whitespace-nowrap transition-transform duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 motion-reduce:transition-none dark:border-zinc-200'
              >
                Generate Room
              </Button>

              {/* Always present, so the row never reflows when the count
                  arrives. The count appears once known; /rooms handles the
                  empty case with its own explanation and action. */}
              {/* `outline` paints border-zinc-950/10 -- a 10% black, which
                  renders grey next to the solid orange primary. `plain` sets
                  border-transparent instead, so the border below is stated
                  important to win against whichever the variant emits. */}
              <Button
                href='/rooms/'
                plain
                className='shadow-brutal-sm flex-1 rounded-none border-2! border-black! bg-white px-8 py-3 text-lg font-semibold whitespace-nowrap text-black transition-transform duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 motion-reduce:transition-none dark:border-white! dark:bg-black dark:text-white'
              >
                Your Rooms
                {roomCount !== null && roomCount > 0
                  ? ` (${roomCount > 99 ? "99+" : String(roomCount)})`
                  : ""}
              </Button>
            </div>
            <div className='-mx-2 flex flex-wrap items-center justify-center gap-x-2 font-mono text-sm md:justify-start'>
              {["Protocol", "Roadmap", "Explorer", "Developers"].map(
                (label) => (
                  <Link
                    key={label}
                    href={`/${label.toLowerCase()}/`}
                    className='rounded px-2 py-2.5 font-semibold text-zinc-600 hover:text-orange-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 dark:text-zinc-400 dark:hover:text-orange-300'
                  >
                    {label}
                  </Link>
                ),
              )}
              <Link
                href='https://github.com/p2party/p2party-js'
                target='_blank'
                rel='noopener noreferrer'
                className='inline-flex items-center justify-center gap-1.5 rounded-none px-2 py-2.5 font-mono text-sm font-semibold whitespace-nowrap text-zinc-600 transition-colors hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 dark:text-zinc-400 dark:hover:text-white'
              >
                <svg className='size-4' fill='currentColor' viewBox='0 0 24 24'>
                  <path
                    fillRule='evenodd'
                    d='M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.009-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z'
                    clipRule='evenodd'
                  />
                </svg>
                SDK source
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
              · <a href={documentHref("/explorer/testnet/")}>Explore Hazel</a>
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
      {/* Three steps */}
      <section
        className='relative mb-14 w-full max-w-6xl'
        aria-labelledby='three-steps'
      >
        <h2
          id='three-steps'
          className='mb-2 text-center text-3xl font-black tracking-[-0.055em] text-zinc-950 sm:text-4xl dark:text-white'
        >
          Start In{" "}
          <span className='text-orange-600 dark:text-orange-500'>
            Three Steps
          </span>
        </h2>
        <p className='mx-auto mb-8 max-w-xl text-center text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
          Rooms are tested automatically in Chromium.
        </p>
        <ol
          aria-label='How to use p2party'
          className='grid gap-6 sm:grid-cols-3'
        >
          {threeSteps.map((step, index) => (
            <li
              key={step.title}
              className='relative border-2 border-zinc-950 bg-white p-6 dark:border-zinc-200 dark:bg-zinc-950'
            >
              <span
                aria-hidden='true'
                className='text-darkOrange mb-3 block font-mono text-3xl font-black'
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className='mb-2 font-mono text-base font-bold text-zinc-950 dark:text-white'>
                {step.title}
              </h3>
              <p className='text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      </section>
      {/* Feature cards */}
      <h2 className='sr-only'>What a room does</h2>
      <div className='relative mx-auto mb-14 grid w-full max-w-6xl gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        {features.map((f, i) => (
          <div
            key={f.title}
            className='group shadow-brutal-sm hover:shadow-brutal border-2 border-zinc-950 bg-white p-6 transition-all duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 motion-reduce:transition-none dark:border-zinc-200 dark:bg-zinc-950'
            style={{ animationDelay: `${i * 120}ms` }}
          >
            <div className='bg-darkOrange shadow-brutal-sm mb-3 inline-flex border-2 border-zinc-950 p-2 text-white dark:border-zinc-200'>
              {f.icon}
            </div>
            <h3 className='font-mono text-base font-bold text-zinc-950 dark:text-white'>
              {f.title}
            </h3>
            <p className='mt-1.5 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
              {f.desc}
            </p>
          </div>
        ))}
      </div>
      {/* How it works — the offensive protocol */}
      <div className='relative mb-20 w-full max-w-6xl'>
        <h2 className='mb-2 text-center text-3xl font-black tracking-[-0.055em] text-zinc-950 sm:text-4xl dark:text-white'>
          How{" "}
          <span className='text-orange-600 dark:text-orange-500'>
            Offensive
          </span>{" "}
          Cryptography Works
        </h2>
        <p className='mx-auto mb-10 max-w-xl text-center text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
          Every cell on the wire is the same size. Its timing and the number of
          cells are still visible. A room can choose a fixed sending rhythm to
          change what an observer sees.
        </p>

        <div className='grid gap-6 sm:grid-cols-2 lg:grid-cols-3'>
          {steps.map((s) => (
            <div
              key={s.num}
              className='relative border-2 border-zinc-950 bg-white p-6 dark:border-zinc-200 dark:bg-zinc-950'
            >
              <span className='text-darkOrange mb-3 block font-mono text-3xl font-black'>
                {s.num}
              </span>
              <h3 className='mb-2 font-mono text-base font-bold text-zinc-950 dark:text-white'>
                {s.title}
              </h3>
              <p className='text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
                {s.body}
              </p>
            </div>
          ))}
        </div>
      </div>
      {/* Release features and measured outcomes */}
      <div className='relative mb-20 w-full max-w-6xl'>
        <h2 className='mb-2 text-center text-3xl font-black tracking-[-0.055em] text-zinc-950 sm:text-4xl dark:text-white'>
          What It Does{" "}
          <span className='text-orange-600 dark:text-orange-500'>Today</span>
        </h2>
        <p className='mx-auto mb-8 max-w-2xl text-center text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
          This site runs SDK {releases.sdk.version} and signaling server{" "}
          {releases.signaling.server}. Rooms use signaling v
          {releases.signaling.protocol} to find peers and peer protocol v
          {releases.sdk.messageProtocol} to encrypt messages.{" "}
          <Link
            href='/blog/recovering-transfers-and-verifying-ledger-moves/'
            className='text-orange-700 underline underline-offset-4 dark:text-orange-400'
          >
            How a file survives a reconnect and how a validator checks a payment
          </Link>
          .
        </p>
        <p className='mx-auto mb-10 max-w-xl text-center text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
          The signaling service can see room membership and connection times.
          Independent review and wider network measurements remain open.{" "}
          <Link
            href='/roadmap/'
            className='text-orange-700 underline underline-offset-4 dark:text-orange-400'
          >
            Read the roadmap
          </Link>
          .
        </p>

        <div className='grid gap-6 lg:grid-cols-2'>
          <div>
            <h3 className='mb-3 font-mono text-xs font-bold tracking-[0.18em] text-orange-700 uppercase dark:text-orange-400'>
              Live on the public service
            </h3>
            <ul className='space-y-3' aria-label='Live on the public service'>
              {capabilitiesIn("live").map((item) => (
                <li
                  key={item.id}
                  className='border-2 border-zinc-950 bg-white p-4 dark:border-zinc-200 dark:bg-zinc-950'
                >
                  <h4 className='font-mono text-sm font-bold text-zinc-950 dark:text-white'>
                    {item.title}
                  </h4>
                  <p className='mt-1.5 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
                    {item.description}{" "}
                    <Link
                      href={item.evidence}
                      className='text-orange-700 underline underline-offset-4 dark:text-orange-400'
                    >
                      {item.evidenceLabel}
                    </Link>
                  </p>
                </li>
              ))}
            </ul>
            <p className='mt-4 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
              Bringing a wallet to this browser?{" "}
              <a
                href={documentHref("/wallet/#restore")}
                referrerPolicy='no-referrer'
                className='text-orange-700 underline underline-offset-4 dark:text-orange-400'
              >
                Restore a wallet
              </a>
              {" · "}
              <Link
                href='/token/'
                className='text-orange-700 underline underline-offset-4 dark:text-orange-400'
              >
                What is P2PARTY?
              </Link>
            </p>
          </div>

          <div>
            <h3 className='mb-3 font-mono text-xs font-bold tracking-[0.18em] text-zinc-500 uppercase dark:text-zinc-400'>
              Verified outcomes
            </h3>
            <ul className='space-y-3'>
              {results.map((item) => (
                <li
                  key={item.title}
                  className='border-2 border-zinc-400 bg-zinc-50 p-4 dark:border-zinc-600 dark:bg-black'
                >
                  <h4 className='font-mono text-sm font-bold text-zinc-950 dark:text-white'>
                    <Link
                      href={item.href}
                      className='underline decoration-orange-500 underline-offset-4'
                    >
                      {item.title}
                    </Link>
                  </h4>
                  <p className='mt-1.5 text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
                    {item.body}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      {/* Infrastructure */}
      <div className='relative mb-20 w-full max-w-6xl'>
        <h2 className='mb-2 text-center text-3xl font-black tracking-[-0.055em] text-zinc-950 sm:text-4xl dark:text-white'>
          Minimal{" "}
          <span className='text-orange-600 dark:text-orange-500'>
            Infrastructure
          </span>
        </h2>
        <p className='mx-auto mb-10 max-w-xl text-center text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
          The signaling service introduces peers and helps them reconnect.
          Messages and files travel over WebRTC, directly when possible or
          through a TURN relay that carries encrypted traffic.
        </p>

        <div className='grid gap-6 sm:grid-cols-2 lg:grid-cols-3'>
          <div className='relative border-2 border-zinc-950 bg-white p-6 dark:border-zinc-200 dark:bg-zinc-950'>
            <div className='bg-darkOrange shadow-brutal-sm mb-3 inline-flex border-2 border-zinc-950 p-2 text-white dark:border-zinc-200'>
              <svg
                xmlns='http://www.w3.org/2000/svg'
                viewBox='0 0 24 24'
                fill='currentColor'
                className='size-6'
              >
                <path d='M5.507 4.048A3 3 0 0 1 7.785 3h8.43a3 3 0 0 1 2.278 1.048l1.722 2.008A4.533 4.533 0 0 0 19.5 6h-15c-.243 0-.482.02-.715.056l1.722-2.008Z' />
                <path
                  fillRule='evenodd'
                  d='M1.5 10.5a3 3 0 0 1 3-3h15a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3v-6Zm15 3.75a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm2.25-.75a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z'
                  clipRule='evenodd'
                />
              </svg>
            </div>
            <h3 className='mb-2 font-mono text-base font-bold text-zinc-950 dark:text-white'>
              Signaling &amp; Testnet RPC
            </h3>
            <p className='text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
              Introduces peers by room hash and helps them reconnect. The same
              host runs the RPC and validator for P2Party Hazel. Messages and
              files travel separately over WebRTC.
            </p>
          </div>

          <div className='relative border-2 border-zinc-950 bg-white p-6 dark:border-zinc-200 dark:bg-zinc-950'>
            <div className='bg-darkOrange shadow-brutal-sm mb-3 inline-flex border-2 border-zinc-950 p-2 text-white dark:border-zinc-200'>
              <svg
                xmlns='http://www.w3.org/2000/svg'
                viewBox='0 0 24 24'
                fill='currentColor'
                className='size-6'
              >
                <path
                  fillRule='evenodd'
                  d='M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM8.547 4.505a8.25 8.25 0 1 0 11.672 8.214l-.46-.46a2.252 2.252 0 0 1-.422-.586l-1.08-2.16a.414.414 0 0 0-.663-.107.827.827 0 0 1-.812.21l-1.273-.363a.89.89 0 0 0-.738.135l-.57.38a.716.716 0 0 1-.88-.106l-1.289-1.29a.354.354 0 0 0-.174-.1l-1.835-.459a.429.429 0 0 0-.39.114l-.7.7a.418.418 0 0 1-.58.013l-.646-.573a.428.428 0 0 0-.695.16l-.874 2.185a.753.753 0 0 1-.393.375.74.74 0 0 1-.54 0 .752.752 0 0 1-.394-.375c-.05-.125-.073-.259-.068-.393l.098-2.467a.419.419 0 0 1 .318-.39l.749-.188a.428.428 0 0 0 .317-.393V4.98c0-.074-.019-.147-.056-.212a.418.418 0 0 0-.2-.19l-.178-.082Z'
                  clipRule='evenodd'
                />
              </svg>
            </div>
            <h3 className='mb-2 font-mono text-base font-bold text-zinc-950 dark:text-white'>
              STUN Server
            </h3>
            <p className='text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
              Helps each browser discover its own public address so peers behind
              NATs can connect directly. No media is relayed — STUN only
              reflects your address back to you.
            </p>
          </div>

          <div className='relative border-2 border-zinc-950 bg-white p-6 dark:border-zinc-200 dark:bg-zinc-950'>
            <div className='bg-darkOrange shadow-brutal-sm mb-3 inline-flex border-2 border-zinc-950 p-2 text-white dark:border-zinc-200'>
              <svg
                xmlns='http://www.w3.org/2000/svg'
                viewBox='0 0 24 24'
                fill='currentColor'
                className='size-6'
              >
                <path
                  fillRule='evenodd'
                  d='M15.97 2.47a.75.75 0 0 1 1.06 0l4.5 4.5a.75.75 0 0 1 0 1.06l-4.5 4.5a.75.75 0 1 1-1.06-1.06l3.22-3.22H7.5a.75.75 0 0 1 0-1.5h11.69l-3.22-3.22a.75.75 0 0 1 0-1.06Zm-7.94 9a.75.75 0 0 1 0 1.06L4.81 15.75H16.5a.75.75 0 0 1 0 1.5H4.81l3.22 3.22a.75.75 0 1 1-1.06 1.06l-4.5-4.5a.75.75 0 0 1 0-1.06l4.5-4.5a.75.75 0 0 1 1.06 0Z'
                  clipRule='evenodd'
                />
              </svg>
            </div>
            <h3 className='mb-2 font-mono text-base font-bold text-zinc-950 dark:text-white'>
              TURN Relay
            </h3>
            <p className='text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
              A last-resort relay for the rare case when two peers are both
              behind symmetric NATs. Traffic is still end-to-end encrypted — the
              relay cannot read it. The signaling and TURN servers run on
              Hetzner in the EU.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
};

export default HomePage;
