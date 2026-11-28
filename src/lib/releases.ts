import releases from "../content/releases.json";

/**
 * The current SDK release and the signaling it speaks. Every page that states
 * a current version reads it from src/content/releases.json, and a test ties
 * that file to the SDK this site is built with.
 */
export { releases };

const VALUES: Record<string, string> = {
  "sdk.version": releases.sdk.version,
  "sdk.date": releases.sdk.date,
  "sdk.messageProtocol": String(releases.sdk.messageProtocol),
  "sdk.release": releases.sdk.release,
  "sdk.tarball": releases.sdk.tarball,
  "sdk.cdn": releases.sdk.cdn,
  "sdk.integrity": releases.sdk.integrity,
  "signaling.protocol": String(releases.signaling.protocol),
  "signaling.server": releases.signaling.server,
};

/**
 * Markdown with each `{{sdk.version}}`-style name replaced by the current
 * release's value, so a guide cannot keep its own copy of a version. An
 * unknown name throws: the build fails rather than publishing the braces.
 */
export const withReleaseValues = (markdown: string) =>
  markdown.replace(/\{\{\s*([A-Za-z.]+)\s*\}\}/gu, (_, name: string) => {
    const value = VALUES[name];
    if (value === undefined)
      throw new Error(`Unknown release value {{${name}}}`);
    return value;
  });

/** "0.15.0" to "0.15.2", or the one version when both ends are the same. */
export const versionRange = ([from, to]: readonly string[]) =>
  from === to ? from : `${from} to ${to}`;
