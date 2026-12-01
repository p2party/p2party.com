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
          {demo
            ? "Watch two peers find each other on this device."
            : "A one-to-one text chat with no room name. Two servers introduce you, then your browsers talk directly."}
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
