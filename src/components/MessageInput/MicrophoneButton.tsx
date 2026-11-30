import { useEffect, useRef, useState } from "react";
import { MicrophoneIcon, StopIcon } from "@heroicons/react/24/solid";
import { Button } from "../button";

export interface MessageInputProps {
  handleFiles: (files: FileList) => void;
  disabled?: boolean;
}

const MicrophoneButton = ({
  handleFiles,
  disabled = false,
}: MessageInputProps) => {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const mounted = useRef(true);
  const changing = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState("");

  const synthFileList = (file: File): FileList => {
    const dt = new DataTransfer();
    dt.items.add(file);
    return dt.files;
  };

  const pickMime = () => {
    const c = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/ogg;codecs=opus",
      "audio/mp4",
    ];
    for (const m of c) {
      if (window.MediaRecorder?.isTypeSupported?.(m)) return m;
    }
    return "";
  };

  const startRecording = async () => {
    if (isRecording) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!mounted.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;

    try {
      const mimeType = pickMime();
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = mr;
      chunksRef.current = [];

      mr.ondataavailable = (e) => {
        if (e.data?.size) chunksRef.current.push(e.data);
      };

      mr.start();
      setIsRecording(true);
    } catch (cause) {
      // The microphone is already live at this point. If MediaRecorder cannot
      // be constructed or started, release it rather than leaving the browser
      // showing a recording indicator for a recorder that never ran.
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      mediaRecorderRef.current = null;
      throw cause;
    }
  };

  const stopRecording = async () => {
    if (!isRecording) return;
    setIsRecording(false);

    const mr = mediaRecorderRef.current;
    if (!mr) return;

    await new Promise<void>((res) => {
      mr.onstop = () => res();
      if (mr.state === "recording") mr.stop();
      else res();
    });

    try {
      const type = mr.mimeType || "audio/webm";
      const blob = new Blob(chunksRef.current, { type });
      const ext = type.includes("mp4")
        ? "m4a"
        : type.includes("ogg")
          ? "ogg"
          : "webm";
      const file = new File([blob], `recording-${Date.now()}.${ext}`, { type });
      if (file.size > 0 && mounted.current) {
        handleFiles(synthFileList(file));
      }
    } finally {
      chunksRef.current = [];
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      mediaRecorderRef.current = null;
    }
  };

  const toggleRecording = async () => {
    if (changing.current) return;
    changing.current = true;
    // React drops this handler's promise, so an unhandled rejection here would
    // be invisible — and a denied permission prompt is the single most common
    // outcome, not an edge case.
    try {
      setError("");
      if (isRecording) await stopRecording();
      else await startRecording();
    } catch (cause) {
      setIsRecording(false);
      const name = cause instanceof DOMException ? cause.name : "";
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone access was denied. Allow it in your browser to record."
          : name === "NotFoundError"
            ? "No microphone was found."
            : "Recording failed. Check that another app is not using the microphone.",
      );
    } finally {
      changing.current = false;
    }
  };

  return (
    <div className='relative shrink-0'>
      <Button
        plain
        disabled={disabled && !isRecording}
        onClick={toggleRecording}
        aria-pressed={isRecording}
        aria-label='Record a voice message'
        className='composer-tool composer-microphone'
        title={
          isRecording ? "Stop and send voice message" : "Record a voice message"
        }
      >
        {isRecording ? (
          <StopIcon aria-hidden='true' />
        ) : (
          <MicrophoneIcon aria-hidden='true' />
        )}
      </Button>
      {error.length > 0 && (
        <p
          role='alert'
          className='absolute bottom-full left-0 z-10 mb-1 w-64 max-w-[60vw] border border-red-500 bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950 dark:text-red-200'
        >
          {error}
        </p>
      )}
    </div>
  );
};

export default MicrophoneButton;
