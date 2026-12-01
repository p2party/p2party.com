import { useRef } from "react";

import { PaperClipIcon } from "@heroicons/react/24/solid";

export interface AttachmentControlProps {
  handleFiles: (files: FileList) => void;
  disabled?: boolean;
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
