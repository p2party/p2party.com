import { roomFileVolunteering } from "../../lib/volunteerPreference";
import { RoomConnectionChoice } from "../RoomFacts";
import { openVolunteerSettings } from "../../lib/openVolunteerSettings";
import { loadGroup } from "../../lib/openPrivateGroup";
import { FC, lazy, Suspense, useState, useSyncExternalStore } from "react";

import * as Headless from "@headlessui/react";

import { Alert, AlertActions, AlertTitle, AlertBody } from "../alert";
import { Button } from "../button";
import { Divider } from "../divider";
import { Description, Fieldset, Label } from "../fieldset";

import {
  onRoomConnection,
  recoveryPreference,
  selectRecovery,
} from "../../lib/roomConnection";

import { Switch, SwitchField, SwitchGroup } from "../switch";

import type { Dispatch, SetStateAction } from "react";

// The operator form rides in the room's chunk, fetched when Advanced opens.
const IntroductionOperatorSettings = lazy(async () => ({
  default: (await loadGroup()).IntroductionOperatorSettings,
}));

interface SettingsAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}

const SettingsAlert: FC<SettingsAlertProps> = ({ isOpen, setIsOpen }) => {
  const [advanced, setAdvanced] = useState(false);
  const recovery = useSyncExternalStore(
    onRoomConnection,
    recoveryPreference,
    () => true,
  );

  return (
    <Alert open={isOpen} onClose={setIsOpen} size='3xl'>
      <AlertTitle>Settings</AlertTitle>
      <AlertBody>
        <RoomConnectionChoice />
        <details
          className='settings-advanced'
          onToggle={(event) => setAdvanced(event.currentTarget.open)}
        >
          <summary>Advanced</summary>
          <Fieldset>
            <SwitchGroup>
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

            <label className='block'>
              <RoomFilePreference />
            </label>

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
function RoomFilePreference() {
  const enabled = useSyncExternalStore(
    roomFileVolunteering.subscribe,
    roomFileVolunteering.read,
    () => false,
  );
  return (
    <>
      <input
        type='checkbox'
        checked={enabled}
        onChange={(event) => roomFileVolunteering.set(event.target.checked)}
      />{" "}
      Help other room recipients by forwarding verified file chunks
    </>
  );
}
