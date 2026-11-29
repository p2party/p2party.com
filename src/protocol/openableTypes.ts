/**
 * The file types this app hands to a viewer, each with the extension a native
 * copy is saved under: a browser tab on the web, the operating system's opener
 * on Android and iOS.
 *
 * A received file's MIME type follows the message type its sender chose, and
 * MessageType includes ImageSVG, CodeHTML and ExecutableAPK. On the web a
 * blob: URL inherits this page's origin, so a peer's .html or .svg opened in a
 * tab would run script against our localStorage and IndexedDB, which hold
 * identity and ratchet state. On Android and iOS the type picks the receiving
 * application: an APK goes to the package installer, HTML and SVG to a
 * browser. Only types that cannot carry script are listed. The audio and video
 * entries are the SDK's own (KnownMimeType), which is every type a read-back
 * file can carry.
 */
export const OPENABLE_TYPES: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/aac": "aac",
  "audio/flac": "flac",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-msvideo": "avi",
  "video/x-matroska": "mkv",
  "video/x-ms-wmv": "wmv",
  "video/x-flv": "flv",
};

/** The type without parameters, lower-cased, when it is allowlisted. */
export const openableMimeType = (type: string): string | undefined => {
  const mime = type.split(";", 1)[0].trim().toLowerCase();
  // image/svg+xml must never match: SVG is a script-bearing document.
  return Object.prototype.hasOwnProperty.call(OPENABLE_TYPES, mime)
    ? mime
    : undefined;
};
