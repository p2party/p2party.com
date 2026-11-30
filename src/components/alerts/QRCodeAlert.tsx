import { NamedRoomInvitation } from "../room/NamedRoomInvitation";
import { sharedRoomName } from "../../protocol/roomUiKeys";
import { RoomInviteWords } from "../room/RoomInviteWords";
import { useEffect, useRef, useState } from "react";

import { Alert, AlertActions, AlertTitle, AlertBody } from "../alert";
import { Button } from "../button";
import { coverModeSummary, roomPqModeParameterSet } from "../../protocol/v4";
import { openFileInApp } from "../../protocol/nativeFiles";
import { nativePlatform } from "../../lib/nativeShell";
import { drawInviteQr, INVITE_QR_PIXELS } from "../../lib/inviteQr";
import { INVITE_FRAGMENT } from "../../lib/inviteWords";

import type { Dispatch, SetStateAction } from "react";
import type { RoomPolicyV1 } from "p2party";

export interface QRCodeAlertProps {
  room?: string;
  inviteUrl: string;
  roomPolicy: RoomPolicyV1;
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}

/**
 * The dialog's words, apart from the dialog: a closed Headless UI dialog
 * renders nothing on the server, so this is what a test can render.
 */
export const ShareRoomWords = ({
  roomPolicy,
}: {
  roomPolicy: RoomPolicyV1;
}) => (
  <>
    <p className='mt-4 text-sm text-zinc-700 dark:text-zinc-300'>
      {INVITE_FRAGMENT}{" "}
      {roomPolicy.authMode === "pin"
        ? "This room needs a PIN as well: send it separately."
        : "This room has no PIN."}
    </p>
    <details className='mt-2 text-xs text-zinc-500 dark:text-zinc-400'>
      <summary className='cursor-pointer'>Details</summary>
      <p className='mt-1 font-mono'>
        ML-KEM-{roomPqModeParameterSet(roomPolicy.pqMode)} ·{" "}
        {roomPolicy.authMode === "pin" ? "PIN required" : "no room PIN"} ·{" "}
        {coverModeSummary(roomPolicy)}
      </p>
    </details>
  </>
);

const QRCodeAlert = ({
  room,
  inviteUrl,
  roomPolicy,
  isOpen,
  setIsOpen,
}: QRCodeAlertProps) => {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [qrResult, setQrResult] = useState<{
    canvas: HTMLCanvasElement;
    inviteUrl: string;
    status: "ready" | "error";
  } | null>(null);
  const [downloadError, setDownloadError] = useState("");
  const downloadGeneration = useRef(0);
  const [copyResult, setCopyResult] = useState({ inviteUrl: "", value: "" });
  const copyStatus = copyResult.inviteUrl === inviteUrl ? copyResult.value : "";
  const qrStatus =
    isOpen && qrResult?.canvas === canvas && qrResult?.inviteUrl === inviteUrl
      ? qrResult.status
      : "loading";

  useEffect(() => {
    // The dialog mounts its portal after opening. A callback ref makes the
    // effect follow the actual canvas instead of racing the portal mount.
    if (!isOpen || !canvas || inviteUrl.length === 0) return;
    const downloads = downloadGeneration;
    let cancelled = false;
    let ctx: CanvasRenderingContext2D | null = null;
    void (async () => {
      try {
        ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is unavailable");
        if (await drawInviteQr(canvas, ctx, inviteUrl, () => !cancelled))
          setQrResult({ canvas, inviteUrl, status: "ready" });
      } catch {
        if (!cancelled) setQrResult({ canvas, inviteUrl, status: "error" });
      }
    })();

    return () => {
      cancelled = true;
      downloads.current++;
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [canvas, inviteUrl, isOpen]);

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyResult({ inviteUrl, value: `${label} copied` });
    } catch {
      setCopyResult({
        inviteUrl,
        value: `Could not copy ${label.toLowerCase()}`,
      });
    }
  };

  const handleDownload = async () => {
    if (!canvas || qrStatus !== "ready") return;
    const generation = ++downloadGeneration.current;
    setDownloadError("");
    try {
      const png = canvas.toDataURL("image/png");
      if (nativePlatform() === "web") {
        const link = document.createElement("a");
        link.href = png;
        link.download = "p2party-room-invite.png";
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        // iOS no longer lists the app's Documents in the Files app, and the
        // invitation is a room capability that should not outlive its use. A
        // copy in the cache folder is shown in the system preview, whose share
        // button saves it wherever the user chooses; startup and purges remove
        // the copy. Decoded here rather than fetched: the CSP has no data: in
        // connect-src.
        const bytes = Uint8Array.from(
          atob(png.slice(png.indexOf(",") + 1)),
          (character) => character.charCodeAt(0),
        );
        await openFileInApp(
          new Blob([bytes], { type: "image/png" }),
          "p2party-room-invite.png",
        );
      }
      if (generation === downloadGeneration.current) close();
    } catch {
      if (generation === downloadGeneration.current) {
        setDownloadError(
          "Could not download the QR code. You can still copy the link.",
        );
      }
    }
  };

  const close = () => {
    downloadGeneration.current++;
    setCopyResult({ inviteUrl: "", value: "" });
    setQrResult(null);
    setDownloadError("");
    setIsOpen(false);
  };

  const handleOpenChange = (open: boolean) => {
    if (open) setIsOpen(true);
    else close();
  };

  if (room && sharedRoomName(room))
    return (
      <Alert open={isOpen} onClose={handleOpenChange} size='lg'>
        <AlertTitle>Share this room</AlertTitle>
        <AlertBody>
          <NamedRoomInvitation key={room} room={room} />
        </AlertBody>
        <AlertActions>
          <Button plain onClick={close}>
            Close
          </Button>
        </AlertActions>
      </Alert>
    );
  return (
    <Alert open={isOpen} onClose={handleOpenChange} size='lg'>
      <AlertTitle>Share this room</AlertTitle>
      <AlertBody>
        <div className='flex justify-center'>
          <canvas
            ref={setCanvas}
            role='img'
            aria-label='Room invitation QR code'
            className='w-64 border-0 select-none'
            width={INVITE_QR_PIXELS}
            height={INVITE_QR_PIXELS}
            style={{ width: "16rem", height: "16rem" }}
          />
        </div>
        {qrStatus === "loading" && <p role='status'>Creating QR code…</p>}
        {(qrStatus === "error" || downloadError) && (
          <p role='alert'>
            {qrStatus === "error"
              ? "Could not create the QR code. You can still copy the link."
              : downloadError}
          </p>
        )}
        <RoomInviteWords key={inviteUrl} inviteUrl={inviteUrl} />
        <ShareRoomWords roomPolicy={roomPolicy} />
        <p aria-live='polite' className='mt-2 min-h-4 font-mono text-xs'>
          {copyStatus}
        </p>
      </AlertBody>
      <AlertActions className='sm:flex-wrap'>
        <Button plain onClick={close}>
          Close
        </Button>
        <Button plain onClick={handleDownload} disabled={qrStatus !== "ready"}>
          Download QR
        </Button>
        <Button color='orange' onClick={() => copy("Link", inviteUrl)}>
          Copy link
        </Button>
      </AlertActions>
    </Alert>
  );
};

export default QRCodeAlert;
