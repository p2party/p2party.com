import {
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
} from "react";
import { useNavigate } from "react-router";
import { useLocalStorage } from "usehooks-ts";

import p2party from "../protocol/sdk";
import { saveRoomName } from "../protocol/roomUiKeys";
import { RoomConnectionChoice } from "./RoomConnectionChoice";
import { ServerNotice } from "./alerts/ServerNotice";
import { useServerNotice } from "../hooks/useServerNotice";
import {
  DEFAULT_SIGNALING_URL,
  SIGNALING_SERVER_KEY,
} from "../lib/serverNotice";

import {
  Alert,
  AlertActions,
  AlertBody,
  AlertDescription,
  AlertTitle,
} from "./alert";
import { Button } from "./button";
import { Description, Field, Label } from "./fieldset";
import { Input } from "./input";
import { Select } from "./select";
import { Switch, SwitchField } from "./switch";
import { rememberRoomAccess } from "../protocol/roomAccess";
import {
  EVERYTHING_SPECIFIED,
  localRoomPath,
  rememberLocalRoom,
} from "../protocol/localRoomAddress";
import {
  coverBytesPerCycle,
  coverSlotMs,
  COVER_LIMITS,
  immediateRoomPolicyFrom,
  scheduledCoverPresetById,
  scheduledRoomPolicyFrom,
  SCHEDULED_COVER_PRESETS,
  validateCoverSchedule,
  type CoverSchedule,
  type RoomPqMode,
  type RoomPolicyV1,
  type RoomRendezvousMode,
} from "../protocol/v4";

interface RoomSetupAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}

const RoomSetupAlert = ({ isOpen, setIsOpen }: RoomSetupAlertProps) => {
  const navigate = useNavigate();
  // The dialog opens from pages outside the room's providers, so it reads the
  // chosen server where Settings writes it rather than through useRoom.
  const [signalingServerUrl] = useLocalStorage(
    SIGNALING_SERVER_KEY,
    DEFAULT_SIGNALING_URL,
  );
  // Making the room is the decision; the room it opens does not ask again.
  const { acknowledged, acknowledge } = useServerNotice(signalingServerUrl);
  const [roomName, setRoomName] = useState("");
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pin, setPin] = useState("");
  const [pqMode, setPqMode] = useState<RoomPqMode>("hybrid-mlkem768");
  const [coverEnabled, setCoverEnabled] = useState(false);
  const [coverPresetId, setCoverPresetId] = useState("60s");
  const [advanced, setAdvanced] = useState(false);
  const [rendezvousMode, setRendezvousMode] =
    useState<RoomRendezvousMode>("legacy-signaling");
  const [revision, setRevision] = useState(0);
  const [schedule, setSchedule] = useState<CoverSchedule>(() => {
    const preset = scheduledCoverPresetById("60s");
    return {
      coverCadenceMs: preset?.coverCadenceMs ?? 60_000,
      coverLanes: preset?.coverLanes ?? 2,
      coverFramesPerCell: preset?.coverFramesPerCell ?? 32,
      coverDurationEpochs: preset?.coverDurationEpochs ?? 1,
    };
  });
  const immediateCardRef = useRef<HTMLButtonElement>(null);
  const scheduledCardRef = useRef<HTMLButtonElement>(null);

  const selectCoverCard = (enabled: boolean) => {
    setCoverEnabled(enabled);
    setError("");
    (enabled ? scheduledCardRef : immediateCardRef).current?.focus();
  };

  // ARIA radio-group keyboard contract: one tab stop (the checked radio) and
  // arrow keys move the selection.
  const handleCoverGroupKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowDown"
    ) {
      event.preventDefault();
      selectCoverCard(!coverEnabled);
    }
  };
  const [error, setError] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const isWorking = isCreating;

  const close = () => {
    setPin("");
    setError("");
    setIsOpen(false);
  };

  const applyPreset = (id: string) => {
    setCoverPresetId(id);
    const preset = scheduledCoverPresetById(id);
    if (preset)
      setSchedule({
        coverCadenceMs: preset.coverCadenceMs,
        coverLanes: preset.coverLanes,
        coverFramesPerCell: preset.coverFramesPerCell,
        coverDurationEpochs: preset.coverDurationEpochs,
      });
    setError("");
  };

  // The advanced view edits the schedule directly; the default view drives the
  // same fields through presets, so both produce one policy.
  const scheduleError = coverEnabled ? validateCoverSchedule(schedule) : "";

  const selectedPolicy = (): RoomPolicyV1 => {
    const authMode = pinEnabled ? "pin" : "nopin";
    if (!coverEnabled)
      return immediateRoomPolicyFrom(
        authMode,
        pqMode,
        rendezvousMode,
        revision,
      );
    if (scheduleError) throw new Error(scheduleError);
    return scheduledRoomPolicyFrom(
      authMode,
      pqMode,
      schedule,
      rendezvousMode,
      revision,
    );
  };

  const enterRoom = (
    capability: Uint8Array,
    policy: RoomPolicyV1,
    pinBytes?: Uint8Array,
  ) => {
    const compact = p2party.encodeRoomCapabilityBase64Url(capability);
    const roomUrl = p2party.normalizeRoomCapability(compact);
    if (roomName.trim()) saveRoomName(roomUrl, roomName);
    rememberRoomAccess(roomUrl, policy, pinBytes);
    // Straight to the room's local address: the capability never enters the
    // address bar or history. The invitation link is in the room's panel.
    return navigate(
      localRoomPath(rememberLocalRoom(roomUrl, policy, EVERYTHING_SPECIFIED)),
    );
  };

  const createRoom = async () => {
    if (pinEnabled && pin.length === 0) {
      setError("Enter a PIN, or switch PIN authentication off.");
      return;
    }

    setIsCreating(true);
    setError("");
    const pinBytes = pinEnabled ? new TextEncoder().encode(pin) : undefined;
    let capability: Uint8Array | undefined;
    try {
      capability = p2party.generateRoomCapability();
      const policy = selectedPolicy();
      await enterRoom(capability, policy, pinBytes);
      acknowledge();
      setRoomName("");
      setPin("");
      setIsOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not make room");
    } finally {
      capability?.fill(0);
      pinBytes?.fill(0);
      setIsCreating(false);
    }
  };

  return (
    <Alert open={isOpen} onClose={close} size='xl'>
      <AlertTitle>Create a room</AlertTitle>
      <AlertDescription>
        Give your room a name you’ll remember. When it opens, share its private
        invitation with the people you want to talk to.
      </AlertDescription>
      <AlertBody className='space-y-4'>
        <Field>
          <Label htmlFor='room-local-name'>Room name on this device</Label>
          <Input
            id='room-local-name'
            maxLength={64}
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            placeholder='e.g. Friday book club'
            autoComplete='off'
          />
          <Description>
            Find it by this name in Your rooms. Leave it blank for a suggested
            name.
          </Description>
        </Field>
        <RoomConnectionChoice />
        <details className='room-options'>
          <summary>Room privacy settings</summary>
          <p>
            Standard rooms send messages immediately with hybrid encryption.
            Open these settings to require a PIN, change encryption or disguise
            when messages are sent.
          </p>

          <div className='shadow-brutal-sm rounded-none border-2 border-zinc-950 bg-white p-4 dark:border-zinc-200 dark:bg-zinc-950'>
            <SwitchField>
              <Label>Require a room PIN</Label>
              <Description>
                A forwarded invite alone won’t open a PIN room. Give the PIN to
                your guest separately.
              </Description>
              <Switch
                name='Require a room PIN'
                checked={pinEnabled}
                onChange={(enabled) => {
                  setPinEnabled(enabled);
                  if (!enabled) setPin("");
                  setError("");
                }}
              />
            </SwitchField>

            {pinEnabled && (
              <Field className='mt-4'>
                <Label htmlFor='new-room-pin'>Room PIN</Label>
                <Input
                  id='new-room-pin'
                  name='new-room-pin'
                  type='password'
                  autoComplete='new-password'
                  value={pin}
                  disabled={!pinEnabled}
                  onChange={(event) => {
                    setPin(event.target.value);
                    setError("");
                  }}
                  placeholder='Shared secret'
                />
              </Field>
            )}
          </div>

          {/* Simple keeps one decision: whether the room needs a PIN.
            The suite and the traffic policy are real choices, but they have
            defaults that are right for almost everyone and they are the two
            things a first-time visitor cannot evaluate. */}
          <button
            type='button'
            className='room-advanced'
            aria-expanded={advanced}
            onClick={() => setAdvanced(!advanced)}
          >
            {advanced ? "Hide protocol settings" : "Edit protocol settings"}
          </button>
          {advanced && (
            <>
              <Field>
                <Label htmlFor='room-mlkem-suite'>Room-wide ML-KEM suite</Label>
                <Description>
                  Everyone in the room uses this exact suite.
                </Description>
                <Select
                  id='room-mlkem-suite'
                  name='room-mlkem-suite'
                  value={pqMode}
                  onChange={(event) =>
                    setPqMode(event.target.value as RoomPqMode)
                  }
                  className='mt-2'
                >
                  <option value='hybrid-mlkem512'>
                    ML-KEM-512 — smaller/faster (NIST category 1)
                  </option>
                  <option value='hybrid-mlkem768'>
                    ML-KEM-768 — balanced default (NIST category 3)
                  </option>
                  <option value='hybrid-mlkem1024'>
                    ML-KEM-1024 — largest keys (NIST category 5)
                  </option>
                </Select>
              </Field>

              <fieldset>
                <legend className='text-sm font-semibold text-zinc-950 dark:text-white'>
                  Room-wide traffic policy
                </legend>
                <div
                  role='radiogroup'
                  aria-label='Room-wide traffic policy'
                  onKeyDown={handleCoverGroupKeyDown}
                  className='mt-2 grid gap-2 sm:grid-cols-2'
                >
                  <button
                    type='button'
                    role='radio'
                    ref={immediateCardRef}
                    aria-checked={!coverEnabled}
                    aria-label='Immediate'
                    aria-describedby='cover-immediate-description'
                    tabIndex={!coverEnabled ? 0 : -1}
                    onClick={() => selectCoverCard(false)}
                    className={
                      !coverEnabled
                        ? "rounded-xl border-2 border-orange-500 bg-white p-3 text-left dark:bg-zinc-950"
                        : "rounded-xl border-2 border-zinc-300 bg-white p-3 text-left hover:border-orange-400 dark:border-zinc-700 dark:bg-zinc-950"
                    }
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='font-mono text-sm font-semibold'>
                        Immediate
                      </span>
                      <span
                        className={
                          "rounded bg-orange-500 px-2 py-0.5 font-mono text-[10px] font-bold text-white uppercase" +
                          (!coverEnabled ? "" : " invisible")
                        }
                      >
                        selected
                      </span>
                    </div>
                    <p
                      id='cover-immediate-description'
                      className='mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400'
                    >
                      Send now. Uniform cells and per-message padding remain
                      active, but there is no timed cover stream.
                    </p>
                  </button>

                  <button
                    type='button'
                    role='radio'
                    ref={scheduledCardRef}
                    aria-checked={coverEnabled}
                    aria-label='Scheduled cover'
                    aria-describedby='cover-scheduled-description'
                    tabIndex={coverEnabled ? 0 : -1}
                    onClick={() => selectCoverCard(true)}
                    className={
                      coverEnabled
                        ? "rounded-xl border-2 border-orange-500 bg-white p-3 text-left dark:bg-zinc-950"
                        : "rounded-xl border-2 border-zinc-300 bg-white p-3 text-left hover:border-orange-400 dark:border-zinc-700 dark:bg-zinc-950"
                    }
                  >
                    <div className='flex items-center justify-between gap-2'>
                      <span className='font-mono text-sm font-semibold'>
                        Scheduled cover
                      </span>
                      <span
                        className={
                          "rounded bg-orange-500 px-2 py-0.5 font-mono text-[10px] font-bold text-white uppercase" +
                          (coverEnabled ? "" : " invisible")
                        }
                      >
                        selected
                      </span>
                    </div>
                    <p
                      id='cover-scheduled-description'
                      className='mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400'
                    >
                      Every peer emits cells on the same fixed rhythm whether or
                      not it has anything to send, so the schedule decides when
                      a cell goes out instead of your typing. Only measured over
                      loopback so far.
                    </p>
                  </button>
                </div>

                {coverEnabled && !advanced && (
                  <Field className='mt-3'>
                    <Label htmlFor='room-cover-cadence'>Cover cadence</Label>
                    <Description>Everyone follows the same rhythm.</Description>
                    <Select
                      id='room-cover-cadence'
                      name='room-cover-cadence'
                      value={coverPresetId}
                      onChange={(event) => applyPreset(event.target.value)}
                      className='mt-2'
                    >
                      {SCHEDULED_COVER_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label} — {preset.description}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </fieldset>
            </>
          )}

          {advanced && (
            <div className='space-y-4 border-2 border-zinc-950 p-4 dark:border-zinc-200'>
              <p className='font-mono text-[11px] font-bold tracking-[0.15em] text-orange-700 uppercase dark:text-orange-400'>
                every field the policy carries
              </p>

              {coverEnabled ? (
                <div className='grid gap-3 sm:grid-cols-2'>
                  {(
                    [
                      {
                        key: "coverCadenceMs",
                        label: "Cycle length (ms)",
                        min: COVER_LIMITS.minCadenceMs,
                        max: COVER_LIMITS.maxCadenceMs,
                      },
                      {
                        key: "coverLanes",
                        label: "Lanes per peer",
                        min: 1,
                        max: COVER_LIMITS.maxLanes,
                      },
                      {
                        key: "coverFramesPerCell",
                        label: "Cells per lane",
                        min: 1,
                        max: COVER_LIMITS.maxFramesPerCell,
                      },
                      {
                        key: "coverDurationEpochs",
                        label: "Epochs per cycle",
                        min: 1,
                        max: 65535,
                      },
                    ] as const
                  ).map((field) => (
                    <Field key={field.key}>
                      <Label htmlFor={`cover-${field.key}`}>
                        {field.label}
                      </Label>
                      <Input
                        id={`cover-${field.key}`}
                        name={`cover-${field.key}`}
                        type='number'
                        min={field.min}
                        max={field.max}
                        value={schedule[field.key]}
                        onChange={(event) => {
                          setSchedule((previous) => ({
                            ...previous,
                            [field.key]: Number(event.target.value),
                          }));
                          setCoverPresetId("custom");
                          setError("");
                        }}
                      />
                    </Field>
                  ))}
                </div>
              ) : (
                <p className='text-xs text-zinc-500 dark:text-zinc-400'>
                  Schedule fields apply to scheduled cover only.
                </p>
              )}

              {coverEnabled && (
                <p
                  className={
                    "font-mono text-[11px] leading-relaxed " +
                    (scheduleError
                      ? "text-red-700 dark:text-red-400"
                      : "text-zinc-500 dark:text-zinc-400")
                  }
                >
                  {scheduleError ||
                    `${coverSlotMs(schedule).toFixed(1)} ms between cells on a lane · ${String(Math.round(coverBytesPerCycle(schedule) / 1024))} KiB per cycle per peer`}
                </p>
              )}

              <Field>
                <Label htmlFor='room-rendezvous'>Rendezvous</Label>
                <Description>
                  Private options are reserved but not implemented yet.
                </Description>
                <Select
                  id='room-rendezvous'
                  name='room-rendezvous'
                  value={rendezvousMode}
                  onChange={(event) => {
                    setRendezvousMode(event.target.value as RoomRendezvousMode);
                  }}
                  className='mt-2'
                >
                  <option value='legacy-signaling'>
                    Signaling server introduces peers
                  </option>
                  <option value='opaque-token' disabled>
                    Opaque token — not implemented
                  </option>
                  <option value='blind-meeting-point' disabled>
                    Blind meeting point — not implemented
                  </option>
                </Select>
              </Field>

              <Field>
                <Label htmlFor='room-revision'>Policy revision</Label>
                <Description>
                  Distinguishes otherwise identical rooms. Both sides must
                  match.
                </Description>
                <Input
                  id='room-revision'
                  name='room-revision'
                  type='number'
                  min={0}
                  value={revision}
                  onChange={(event) => {
                    setRevision(Math.max(0, Number(event.target.value)));
                    setError("");
                  }}
                  className='mt-2'
                />
              </Field>
            </div>
          )}
        </details>
        {!acknowledged && <ServerNotice serverUrl={signalingServerUrl} />}

        {error && (
          <p
            role='alert'
            className='rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          >
            {error}
          </p>
        )}
      </AlertBody>
      <AlertActions>
        <Button plain onClick={close} disabled={isWorking}>
          Cancel
        </Button>
        <Button
          color='orange'
          onClick={createRoom}
          disabled={isWorking || scheduleError.length > 0}
        >
          {isCreating ? "Creating…" : "Create room"}
        </Button>
      </AlertActions>
    </Alert>
  );
};

export default RoomSetupAlert;
