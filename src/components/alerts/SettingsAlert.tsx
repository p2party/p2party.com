import { RoomConnectionChoice } from "../RoomFacts";
import { openVolunteerSettings } from "../../lib/openVolunteerSettings";
import { loadGroup } from "../../lib/openPrivateGroup";
import { FC, lazy, Suspense, useState, useSyncExternalStore } from "react";
import { useLocalStorage } from "usehooks-ts";

import * as Headless from "@headlessui/react";
import { PlusIcon, XMarkIcon } from "@heroicons/react/20/solid";

import { Alert, AlertActions, AlertTitle, AlertBody } from "../alert";
// import { Link } from "../link";
import { Button } from "../button";
import { Input } from "../input";
import { Divider } from "../divider";
import { Fieldset } from "../fieldset";

import { useRoom } from "../../hooks/useRoom";
import {
  DEFAULT_STUN_URLS,
  onRoomConnection,
  recoveryPreference,
  selectRecovery,
} from "../../lib/roomConnection";
import { DEFAULT_SIGNALING_URL } from "../../lib/serverNotice";
import { coverModeSummary } from "../../protocol/v4";
import { connectDialogDismissedKey } from "../../protocol/roomUiKeys";

// import { Checkbox, CheckboxField } from "../checkbox";
import { Description, Label } from "../fieldset";
import { Switch, SwitchField, SwitchGroup } from "../switch";

import type { ChangeEvent, Dispatch, SetStateAction } from "react";

// The operator form rides in the room dialog's chunk, fetched when Advanced opens.
const IntroductionOperatorSettings = lazy(async () => ({
  default: (await loadGroup()).IntroductionOperatorSettings,
}));

export interface SettingsAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}

const SettingsAlert: FC<SettingsAlertProps> = ({ isOpen, setIsOpen }) => {
  const {
    signalingServerConnectionState,
    connectToSignalingServer,
    disconnectFromSignalingServer,
    onlyConnectWithKnownPeers,
    peers,
    setOnlyConnectToKnownPeers,
    signalingServerUrl,
    setSignalingServerUrl,
    stunServerUrls,
    setStunServerUrls,
    roomPolicy,
    roomUrl,
  } = useRoom({ subscribeToMessages: false });

  const [chunks, setChunks] = useLocalStorage("chunksToSplitMessage", 1);
  const [percentageFilledChunk, setPercentageFilledChunk] = useLocalStorage(
    "percentageFilledChunk",
    90,
  );
  const [pressedCancelInConnect, setPressedCancelInConnect] = useLocalStorage(
    connectDialogDismissedKey(roomUrl),
    false,
  );

  const [newStunUrl, setNewStunUrl] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const recovery = useSyncExternalStore(
    onRoomConnection,
    recoveryPreference,
    () => true,
  );

  const handlePercentageFilledChunk = (e: ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    // if (v < 3) {
    //   setChunks(3);
    if (v < 1) {
      setPercentageFilledChunk(1);
    } else if (v > 99) {
      setPercentageFilledChunk(99);
    } else {
      setPercentageFilledChunk(v);
    }
  };

  const handleChunks = (e: ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    // if (v < 3) {
    //   setChunks(3);
    if (v < 1) {
      setChunks(1);
    } else if (v > 100) {
      setChunks(100);
    } else {
      setChunks(v);
    }
  };

  return (
    <Alert open={isOpen} onClose={setIsOpen} size='3xl'>
      <AlertTitle>Settings</AlertTitle>
      <AlertBody>
        <RoomConnectionChoice />
        <SwitchGroup>
          <SwitchField>
            <Label>Connect only with known peers</Label>
            <Description>
              Only people in your address book can connect to you.
              {!onlyConnectWithKnownPeers &&
                peers.length > 0 &&
                " Turning this on disconnects everyone else."}
            </Description>
            <Switch
              name='Only connect to known peers'
              checked={onlyConnectWithKnownPeers}
              onChange={async (checked) =>
                await setOnlyConnectToKnownPeers(roomUrl ?? "", checked)
              }
            />
          </SwitchField>
        </SwitchGroup>

        <details
          className='settings-advanced'
          onToggle={(event) => setAdvanced(event.currentTarget.open)}
        >
          <summary>Advanced</summary>
          <Fieldset>
            <Headless.Field className='flex flex-col gap-2'>
              <Label>Signaling server URL</Label>
              <Description>
                Finds peers for words-and-PIN rooms and relays when a direct
                link fails.
              </Description>
              <div className='flex items-center gap-2'>
                <Input
                  type='url'
                  name='signalingServerUrl'
                  value={signalingServerUrl}
                  onChange={(e) => setSignalingServerUrl(e.target.value)}
                  placeholder={DEFAULT_SIGNALING_URL}
                  className='flex-1'
                />
                {signalingServerUrl !== DEFAULT_SIGNALING_URL && (
                  <Button
                    plain
                    onClick={() => setSignalingServerUrl(DEFAULT_SIGNALING_URL)}
                    title='Reset to default'
                  >
                    <XMarkIcon className='size-4' />
                  </Button>
                )}
              </div>
            </Headless.Field>

            <Divider className='my-3' />

            <Headless.Field className='flex flex-col gap-2'>
              <Label>STUN servers</Label>
              <Description>
                Address lookup for words-and-PIN rooms; each sees your IP.
              </Description>
              <div className='space-y-2'>
                {stunServerUrls.map((url, i) => (
                  <div key={i} className='flex items-center gap-2'>
                    <Input
                      type='text'
                      value={url}
                      onChange={(e) => {
                        const updated = [...stunServerUrls];
                        updated[i] = e.target.value;
                        setStunServerUrls(updated);
                      }}
                      className='flex-1'
                    />
                    <Button
                      plain
                      onClick={() =>
                        setStunServerUrls(
                          stunServerUrls.filter((_, j) => j !== i),
                        )
                      }
                      title='Remove'
                    >
                      <XMarkIcon className='size-4' />
                    </Button>
                  </div>
                ))}
                <div className='flex items-center gap-2'>
                  <Input
                    type='text'
                    value={newStunUrl}
                    onChange={(e) => setNewStunUrl(e.target.value)}
                    placeholder='stun:stun.example.com:3478'
                    className='flex-1'
                  />
                  <Button
                    outline
                    onClick={() => {
                      if (/^stuns?:[^\s]+$/i.test(newStunUrl.trim())) {
                        setStunServerUrls([
                          ...stunServerUrls,
                          newStunUrl.trim(),
                        ]);
                        setNewStunUrl("");
                      }
                    }}
                    disabled={!/^stuns?:[^\s]+$/i.test(newStunUrl.trim())}
                    title='Add server'
                  >
                    <PlusIcon className='size-4' />
                  </Button>
                </div>
                {JSON.stringify(stunServerUrls) !==
                  JSON.stringify(DEFAULT_STUN_URLS) && (
                  <Button
                    plain
                    className='text-xs'
                    onClick={() => {
                      setStunServerUrls(DEFAULT_STUN_URLS);
                      setNewStunUrl("");
                    }}
                  >
                    Reset to defaults
                  </Button>
                )}
              </div>
            </Headless.Field>

            <Divider className='my-3' />

            <SwitchGroup>
              {roomUrl && (
                <>
                  <SwitchField>
                    <Label>Discoverable now</Label>
                    <Description>
                      Stay connected to the signaling server so peers can find
                      you.
                    </Description>
                    <Switch
                      name='Signaling server connection'
                      checked={signalingServerConnectionState.isConnected}
                      onChange={(checked) =>
                        checked
                          ? connectToSignalingServer(roomUrl ?? "")
                          : disconnectFromSignalingServer()
                      }
                    />
                  </SwitchField>
                  <SwitchField>
                    <Label>Discoverable on focus</Label>
                    <Description>
                      Reconnect to the signaling server when you return to this
                      window.
                    </Description>
                    <Switch
                      name='Be discoverable on focus'
                      checked={!pressedCancelInConnect}
                      onChange={(checked) =>
                        checked
                          ? setPressedCancelInConnect(false)
                          : setPressedCancelInConnect(true)
                      }
                    />
                  </SwitchField>
                </>
              )}
              <SwitchField>
                <Label>Reconnect through introduction servers</Label>
                <Description>
                  For rooms you create: if everyone disconnects, these servers
                  help you find the room again.
                </Description>
                <Switch
                  name='Reconnect through introduction servers'
                  checked={recovery}
                  onChange={selectRecovery}
                />
              </SwitchField>
            </SwitchGroup>

            <Divider className='my-3' />

            {roomUrl && (
              <>
                <Headless.Field className='space-y-1'>
                  <Label>Cover schedule</Label>
                  <Description>
                    This room uses {coverModeSummary(roomPolicy)}, set when the
                    room was made.
                  </Description>
                </Headless.Field>
                <Divider className='my-3' />
              </>
            )}

            <Headless.Field className='justify-left flex items-center gap-12'>
              <div>
                <Label>Real data per cell (%)</Label>
                <Description>The rest is random padding.</Description>
              </div>
              <div className='flex items-center gap-2'>
                <Input
                  type='number'
                  name='percentageFilledChunk'
                  min={1}
                  max={99}
                  className='max-w-20'
                  value={percentageFilledChunk}
                  onChange={handlePercentageFilledChunk}
                />
                <span className='font-mono text-sm text-zinc-500 dark:text-zinc-400'>
                  %
                </span>
              </div>
            </Headless.Field>

            <Divider className='my-3' />

            <Headless.Field className='justify-left flex items-center gap-12'>
              <div>
                <Label>Minimum cells per message</Label>
                <Description>Pads short messages with cover cells.</Description>
              </div>
              <Input
                type='number'
                name='chunks'
                min={1}
                max={100}
                className='max-w-24'
                value={chunks}
                onChange={handleChunks}
              />
            </Headless.Field>

            <Divider className='my-3' />

            <Headless.Field className='space-y-1'>
              <Label>Volunteer forwarding</Label>
              <Description>
                Help two people exchange encrypted connection details; you see
                both IPs.
              </Description>
              <button
                type='button'
                onClick={() => {
                  setIsOpen(false);
                  openVolunteerSettings();
                }}
                className='mt-1 inline-block underline underline-offset-2'
              >
                Volunteer introductions
              </button>
            </Headless.Field>

            <Divider className='my-3' />

            {advanced && (
              <Suspense fallback={null}>
                <IntroductionOperatorSettings />
              </Suspense>
            )}
          </Fieldset>
        </details>
      </AlertBody>
      <AlertActions>
        <Button autoFocus onClick={() => setIsOpen(false)}>
          Done
        </Button>
      </AlertActions>
    </Alert>
  );
};

export default SettingsAlert;
