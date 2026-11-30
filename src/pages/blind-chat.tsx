import { useEffect } from "react";
import BlindPeerChat from "../components/BlindPeerChat";
import BlindRendezvousTrial from "../components/BlindRendezvousTrial";
import { BLIND_CHAT_PATH } from "../lib/blindChatRoute";

export default function BlindChatPage({ demo = false }: { demo?: boolean }) {
  const title = demo ? "Blind chat demo" : "Blind chat";
  useEffect(() => {
    const previous = document.title;
    document.title = title + " · p2party";
    return () => {
      document.title = previous;
    };
  }, [title]);
  return (
    <main className='site-reading blind-page'>
      <header className='site-reading-header'>
        <h1 className='site-title'>{title}</h1>
        <p className='site-intro'>
          {demo ? (
            "Watch two peers find each other on this device. You can try it on your own."
          ) : (
            <>
              Chat one-to-one without giving a signaling server your room name.{" "}
              <a href='/protocol/#blind-rendezvous'>
                Two stores introduce your browsers
              </a>
              , then you message each other directly.
            </>
          )}
        </p>
      </header>
      {demo ? (
        <>
          <BlindRendezvousTrial />
          <a className='blind-secondary' href={BLIND_CHAT_PATH}>
            Invite someone to a blind chat <span aria-hidden='true'>→</span>
          </a>
        </>
      ) : (
        <BlindPeerChat />
      )}
    </main>
  );
}
