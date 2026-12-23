import { createTextBoard, type TextBoard } from "@p2party/rooms";
import { hostedPilot } from "./siteServers";
import { getRoomAlertTicket, sendRoomAlert } from "./roomAlerts";

/** Only the two hosts selected by the build. A link, roster or notification
 * capability can never choose a server for the browser to contact. */
export function hostedTextOptions(
  allowed: () => boolean,
  volunteerTexts: boolean,
) {
  function check() {
    if (!allowed()) throw Error("Room permissions changed.");
  }
  const store = (origin: string): TextBoard => {
    const board = createTextBoard(origin);
    return {
      origin,
      async post(cell, signal) {
        check();
        await board.post(cell, signal);
      },
      async read(after, signal) {
        check();
        return board.read(after, signal);
      },
      async ack(proof, signal) {
        check();
        await board.ack(proof, signal);
      },
      async cleared(after, signal) {
        check();
        return board.cleared(after, signal);
      },
    };
  };
  return {
    textBoard: [
      store(hostedPilot.stores[0]),
      store(hostedPilot.stores[1]),
    ] as const,
    volunteerTexts,
    textAlerts: {
      async ticket() {
        check();
        return getRoomAlertTicket(allowed);
      },
      async notify(ticket: string) {
        check();
        await sendRoomAlert(ticket);
      },
    },
  };
}
