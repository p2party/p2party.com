import { RoomPanel, RoomPanelAction, RoomPanelText } from "./RoomPanel";

/**
 * A room the visitor opened but is not in: they pressed Cancel in the join
 * dialog, or Leave room. It says so and offers the one thing to do next.
 * Cancelling used to leave a red badge reading "press to connect to the
 * signaling server and discover new peers".
 */
const NotJoined = ({ onJoin }: { onJoin: () => void }) => (
  <RoomPanel title='You are not in this room'>
    <RoomPanelText>
      No one in the room can see you or send you anything until you join.
    </RoomPanelText>
    <RoomPanelAction onClick={onJoin}>Join this room</RoomPanelAction>
  </RoomPanel>
);

export default NotJoined;
