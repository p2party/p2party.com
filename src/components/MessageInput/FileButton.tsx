import { useRef, useState, type DragEvent, type ReactNode } from "react";

import { PaperClipIcon } from "@heroicons/react/24/solid";

export interface AttachmentControlProps {
  handleFiles: (files: FileList) => void;
  disabled?: boolean;
}

/** A file drop in a group dialog belongs to that group, including when a
 * named room is open underneath it. Browser text drags keep their usual behavior. */
export function RoomFileDrop({
  as: Container = "div",
  className,
  label,
  handleFiles,
  children,
}: {
  as?: "div" | "section";
  className?: string;
  label?: string;
  handleFiles?: AttachmentControlProps["handleFiles"];
  children: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const accept = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  return (
    <Container
      className={className}
      aria-label={label}
      onDragEnter={(event) => {
        if (accept(event)) setDragging(!!handleFiles);
      }}
      onDragOver={(event) => {
        if (accept(event))
          event.dataTransfer.dropEffect = handleFiles ? "copy" : "none";
      }}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setDragging(false);
      }}
      onDrop={(event) => {
        setDragging(false);
        if (accept(event) && event.dataTransfer.files.length)
          handleFiles?.(event.dataTransfer.files);
      }}
    >
      {dragging && handleFiles && (
        <div className='pointer-events-none absolute inset-0 z-[60] flex items-center justify-center bg-white/85 dark:bg-black/85'>
          <p className='border-2 border-dashed border-orange-500 px-8 py-6 text-center font-mono text-sm font-bold tracking-[0.15em] text-orange-700 uppercase dark:text-orange-400'>
            Drop to send
          </p>
        </div>
      )}
      {children}
    </Container>
  );
}

const FileButton = ({
  handleFiles,
  disabled = false,
}: AttachmentControlProps) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files) handleFiles(files);
  };

  const handleFileClick = () => {
    if (!fileInputRef.current) return;
    fileInputRef.current.value = "";
    fileInputRef.current.click();
  };

  return (
    <>
      <input
        type='file'
        ref={fileInputRef}
        onChange={handleFileSelect}
        className='hidden'
        multiple
      />

      <button
        type='button'
        onClick={handleFileClick}
        disabled={disabled}
        className='composer-tool'
        aria-label='Attach files'
        title='Attach files'
      >
        <PaperClipIcon />
      </button>
    </>
  );
};

export default FileButton;
