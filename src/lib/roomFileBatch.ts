import { ROOM_FILE_MAX_BYTES } from "@p2party/rooms";
import { displayFileName } from "./roomAttachment";

type Member = { identity: string };

/** Match sendFile's audience. A member going offline retains their seat. */
export function fileAudience(view?: {
  members: readonly Member[];
  paused?: readonly Member[];
}) {
  if (!view) return;
  return JSON.stringify(
    [...view.members, ...(view.paused ?? [])].map((m) => m.identity).sort(),
  );
}

export type FailedFile = {
  id: string;
  file: File;
  name: string;
  reason: string;
  /** Retry only while the original set of recipients is still in the room. */
  audience?: string;
};

export type SendingFile = {
  name: string;
  size: number;
  percent: number | null;
  position: number;
  total: number;
};

type Batch = {
  signal: AbortSignal;
  audience: string;
  currentAudience(): string | undefined;
  send(file: File, confirmed: (bytes: number) => void): Promise<void>;
  progress(file: SendingFile): void;
  sent(file: File): void;
  failed(file: FailedFile): void;
};

/** The SDK accepts one file at a time. A refusal applies to that file alone. */
export async function sendFileBatch(files: readonly File[], batch: Batch) {
  for (const [index, file] of files.entries()) {
    if (batch.signal.aborted) return;
    const name = displayFileName(file.name);
    const fail = (reason: string, audience?: string) =>
      batch.failed({ id: crypto.randomUUID(), file, name, reason, audience });
    if (!file.size) {
      fail("Empty files cannot be sent.");
      continue;
    }
    if (file.size > ROOM_FILE_MAX_BYTES) {
      fail("Choose a file up to 64 GiB.");
      continue;
    }
    if (batch.currentAudience() !== batch.audience) {
      fail(
        "Room members changed. Review who’s here and select this file again.",
      );
      continue;
    }
    const item = {
      name,
      size: file.size,
      position: index + 1,
      total: files.length,
    };
    batch.progress({ ...item, percent: null });
    let percent: number | undefined;
    try {
      await batch.send(file, (bytes) => {
        const next = Math.floor((100 * bytes) / file.size);
        if (next === percent || batch.signal.aborted) return;
        percent = next;
        batch.progress({ ...item, percent });
      });
    } catch {
      if (batch.signal.aborted) return;
      fail(
        "Delivery unconfirmed. Retrying may send a second copy.",
        batch.audience,
      );
      continue;
    }
    batch.sent(file);
  }
}

export type ReceivingFile = {
  transferId: string;
  name: string;
  size: number;
  percent: number;
  from: string;
  sender: string;
};

export function updateReceiving(
  previous: Record<string, ReceivingFile>,
  transferId: string,
  from: string,
  sender: string,
  progress?: { filename: string; totalSize: number; savedSize: number },
) {
  const prior = previous[transferId];
  if (!progress) {
    if (!prior) return previous;
    const next = { ...previous };
    delete next[transferId];
    return next;
  }
  const { totalSize: size, savedSize, filename } = progress;
  const percent = size ? Math.floor((100 * savedSize) / size) : 100;
  if (prior?.percent === percent && prior.sender === sender) return previous;
  return {
    ...previous,
    [transferId]: {
      transferId,
      from,
      sender,
      name: prior?.name ?? displayFileName(filename),
      size,
      percent,
    },
  };
}
