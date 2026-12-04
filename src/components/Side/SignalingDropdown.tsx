import {
  Dropdown,
  DropdownButton,
  DropdownMenu,
  DropdownItem,
} from "../dropdown";
import { SidebarItem } from "../sidebar";

import { XMarkIcon, CheckIcon } from "@heroicons/react/20/solid";

import { useRoom } from "../../hooks/useRoom";
import { serverHost } from "../../lib/roomConnection";

const SignalingDropdown = () => {
  const {
    signalingServerUrl,
    signalingServerConnectionState,
    connectToSignalingServer,
    disconnectFromSignalingServer,
    roomUrl,
  } = useRoom({ subscribeToMessages: false });

  return (
    <Dropdown>
      <DropdownButton as={SidebarItem}>
        <span className='flex min-w-0 items-center gap-3'>
          <span className='min-w-0'>
            <span className='block text-xs/5 font-normal break-all text-zinc-400'>
              {serverHost(signalingServerUrl)} ·{" "}
              {signalingServerConnectionState.isConnected
                ? "discoverable"
                : "not discoverable"}
            </span>
          </span>
        </span>
      </DropdownButton>
      <DropdownMenu className='min-w-64' anchor='bottom start'>
        {signalingServerConnectionState.isConnected && (
          <>
            <DropdownItem onClick={disconnectFromSignalingServer}>
              <XMarkIcon />
              Stop being discoverable
            </DropdownItem>

            {/*
              <DropdownItem>
                <NoSymbolIcon />
                Disconnect and stop receiving signaling info
              </DropdownItem>
            */}
          </>
        )}

        {!signalingServerConnectionState.isConnected && (
          <DropdownItem
            onClick={async () => await connectToSignalingServer(roomUrl ?? "")}
          >
            <CheckIcon />
            Become discoverable
          </DropdownItem>
        )}
      </DropdownMenu>
    </Dropdown>
  );
};

export default SignalingDropdown;
