import source from "../../content/developers/two-browsers.html?raw";
import directory from "../../content/server-directory.json";
import { fillTwoBrowserExample } from "../../lib/twoBrowserExample";

/** The example, with our signaling server from the bundled directory. */
const twoBrowserExample = fillTwoBrowserExample(
  source,
  directory.instances,
);

/**
 * The example file as e2e/developers-example.mjs runs it in two browsers,
 * filled from the directory this site ships with.
 */
export function TwoBrowserExample() {
  return (
    <figure>
      <pre>
        <code>{twoBrowserExample.trimEnd()}</code>
      </pre>
      <figcaption>
        Save this as an HTML file and serve it over HTTPS or from localhost.
      </figcaption>
    </figure>
  );
}
