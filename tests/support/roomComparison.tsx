import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { SidebarPeople } from "../../src/components/room/RoomPeopleMenu";
import { sayTheWords } from "../../src/lib/sayTheWords";

const root = createRoot(document.getElementById("app")!);
const source = (room: string, local: string) => (member: string) =>
  sayTheWords(room, local, member);
let sayWords = source("one", "local");

export function show(peer = "guest", room?: string, local = "local") {
  if (room) sayWords = source(room, local);
  const people = {
    count: 2,
    summary: "You and one other",
    members: [
      { id: local, name: "Me", you: true, host: true },
      { id: peer, name: "Guest", you: false, host: false },
    ],
    actions: [],
    sayWords,
  };
  flushSync(() =>
    root.render(
      <>
        <section>
          <SidebarPeople people={people} />
        </section>
        <section>
          <SidebarPeople people={people} />
        </section>
      </>,
    ),
  );
}
