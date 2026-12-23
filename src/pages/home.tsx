"use client";

import { documentHref } from "../lib/nativeShell";
import { releases } from "../lib/releases";
import { ArrowUpRightIcon } from "@heroicons/react/20/solid";
import { Link } from "../components/link";
import HeroDemo from "../components/custom/HeroDemo";
import { prefetchCryptoModule } from "../protocol/wasm";
import { prefetchRoute } from "../lib/routePrefetch";
import { IDENTITY_ACTIONS, ROOM_PATH } from "./routeTable";

const roomSteps = [
  {
    title: "Create a room",
    body: "Choose Open rooms, then Create room. Your browser makes a private invitation link.",
  },
  {
    title: "Invite someone",
    body: "Send the link privately or show its QR code. It opens the room’s page, where your friend taps Join.",
  },
  {
    title: "Talk and send files",
    body: "Chat and share files while connected. In hosted rooms, servers hold encrypted texts for offline members until pickup or expiry, up to 24 hours.",
  },
];

const HomePage = () => {
  // Pointing at or focusing the button that makes a room fetches what making
  // one needs: the room's code, with the SDK that loads the cryptography
  // module, and the module itself. Nothing of it runs until the room opens.
  const aboutToMakeRoom = () => {
    prefetchRoute(ROOM_PATH);
    prefetchCryptoModule();
  };

  return (
    <main className='home-page'>
      <section className='home-hero' aria-labelledby='home-title'>
        <div className='home-hero-copy'>
          <h1 id='home-title'>
            Privacy that <span>fights back.</span>
          </h1>
          <p className='home-hero-intro'>
            Chat and send files straight from one browser to another. No
            account, nothing to install, and{" "}
            <a href='/protocol/#how-browsers-agree-on-keys'>encryption</a> built
            to make watching expensive.
          </p>
          <div className='home-actions'>
            <Link
              href={ROOM_PATH}
              className='home-create'
              onPointerEnter={aboutToMakeRoom}
              onFocus={aboutToMakeRoom}
              onTouchStart={aboutToMakeRoom}
            >
              Open rooms <ArrowUpRightIcon aria-hidden='true' />
            </Link>
            <Link
              href={ROOM_PATH + IDENTITY_ACTIONS[0].hash}
              className='home-join'
            >
              Your identity
            </Link>
          </div>
        </div>
        <HeroDemo />
        <div
          role='group'
          className='home-protocols'
          aria-label='How p2party works'
        >
          <a href='/protocol/#private-groups'>
            <strong>How browsers find each other</strong>
            <p>
              A secret in your room link lets two browsers recognise each
              other&apos;s encrypted introduction. Every room keeps its member
              list on its members&apos; devices.
            </p>
            <ArrowUpRightIcon aria-hidden='true' />
          </a>
          <a href='/protocol/#the-public-testnet'>
            <strong>How a wallet verifies a payment</strong>
            <p>
              Follow a signed transfer from one owner to the next and see how a
              second validator checks the same test unit’s history.
            </p>
            <ArrowUpRightIcon aria-hidden='true' />
          </a>
        </div>
      </section>
      <div className='home-purpose mb-14 w-full max-w-6xl'>
        <section aria-labelledby='home-goals'>
          <h2 id='home-goals'>What you can use today</h2>
          <div>
            <p>
              p2party is an open research project. Nothing here has been
              independently audited yet.{" "}
              <a href={documentHref("/security/")}>
                What it protects and what it does not
              </a>
            </p>
            <ul>
              <li>
                <strong>A fresh key for each message.</strong> Every live text
                and file is sealed separately for each recipient, under a
                single-use post-quantum key that only that recipient can open.
              </li>
              <li>
                <strong>Cells of one size.</strong> Live texts and files use
                fixed-size encrypted cells. Offline texts are unpadded. Each
                reachable server deletes its encrypted copy immediately after
                verified pickup.
              </li>
              <li>
                <strong>Files you can check and resume.</strong> The recipient
                checks every piece against the file&apos;s fingerprint. A
                transfer can resume from saved progress when the sender is
                reachable again.
              </li>
              <li>
                <strong>The member list stays on your devices.</strong> Servers
                can still use IP addresses, timing and traffic sizes to infer
                who talks to whom. They can link a deletion request’s IP address
                to the copy it removes.
              </li>
            </ul>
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
        <section aria-labelledby='home-economy'>
          <h2 id='home-economy'>The testnet, a ledger experiment</h2>
          <div>
            <p>
              A separate experiment in paying for network help. Its test units
              have no value.
            </p>
            <ul>
              <li>
                <strong>Sponsor an introduction.</strong> One test P2PARTY buys
                a minute for two browsers, and the guest needs no wallet.
              </li>
              <li>
                <strong>Set a delivery budget.</strong> In local trials, senders
                set a spending limit before choosing a route through volunteer
                peers.
              </li>
              <li>
                <strong>Pay for work delivered.</strong> We’re testing which
                signed delivery records a wallet can verify before it pays a
                relay.
              </li>
            </ul>
            <p>
              <a href={documentHref("/whitepaper/")}>
                Read the economic design
              </a>{" "}
              ·{" "}
              <a href={documentHref("/explorer/testnet/")}>
                Explore the testnet
              </a>{" "}
              · <a href={documentHref("/wallet/")}>Open wallet</a>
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
              The file limit is 64 GiB; available browser storage may be much
              smaller. A prepared transfer can resume if the sender retains the
              file, the recipient retains its progress and they can reconnect.
              Tested so far: 64 MiB on our own test setup, 32 KiB on the public
              service.
            </p>
          </div>
          <p>
            Rooms are tested automatically in Chromium. This site runs
            @p2party/rooms {releases.sdk.version} with a local patch for offline
            text delivery and signaling server {releases.signaling.server}.
            Signaling can help a guest join by words and PIN, provide a backup
            for a slow link introduction, or reconnect a returning member.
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
