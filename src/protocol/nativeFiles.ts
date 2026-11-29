import { NATIVE_BUILD, nativePlatform } from "../lib/nativeShell";

/**
 * The app-only file work of the room pages, loaded where it is needed. The
 * Filesystem and file-opener plugins and src/protocol/attachmentOpen.ts are
 * imported on the native paths only, so a web bundle carries none of them.
 *
 * Neither helper resolves a promise to a plugin: a Capacitor plugin answers
 * every property, `then` included.
 */
const pluginsAndHelpers = () => {
  if (!NATIVE_BUILD)
    return Promise.reject(new Error("Native files exist only in the apps"));
  return Promise.all([
    import("@capacitor/filesystem"),
    import("@capawesome-team/capacitor-file-opener"),
    import("./attachmentOpen"),
  ]);
};

/** Open a file with the operating system's viewer, in the apps. */
export const openFileInApp = async (
  blob: Blob,
  filename: string,
): Promise<void> => {
  const [{ Filesystem }, { FileOpener }, { openFileNatively }] =
    await pluginsAndHelpers();
  await openFileNatively(blob, filename, {
    filesystem: Filesystem,
    opener: FileOpener,
  });
};

/** Remove the apps' copies of opened files; nothing to do on the web. */
export const removeAppFileCopies = async (): Promise<void> => {
  const platform = nativePlatform();
  if (platform === "web") return;
  const [{ Filesystem }, , { removeNativeFileCopies }] =
    await pluginsAndHelpers();
  await removeNativeFileCopies(platform, Filesystem);
};
