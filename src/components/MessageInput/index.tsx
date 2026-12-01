import { memo } from "react";
import { useRoom } from "../../hooks/useRoom";
import RoomComposer, { type RoomComposerProps } from "./RoomComposer";

export { COMPOSER_WAITING } from "./RoomComposer";

export interface MessageInputProps extends Omit<
  RoomComposerProps,
  "hasRecipients" | "onSend"
> {
  onSend: (
    message: string | File,
    channel: string,
  ) => boolean | Promise<boolean>;
}

function MessageInput({ onSend, ...props }: MessageInputProps) {
  const { channels, selectedChannel } = useRoom({ subscribeToMessages: false });
  return (
    <RoomComposer
      {...props}
      hasRecipients={channels.length > 0}
      onSend={(text) => onSend(text, selectedChannel)}
    />
  );
}

export default memo(MessageInput);
