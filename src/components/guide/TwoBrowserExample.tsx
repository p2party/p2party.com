import example from "../../content/developers/two-browsers.html?raw";

/**
 * The example file exactly as e2e/developers-example.mjs loads it in two
 * browsers.
 */
export function TwoBrowserExample() {
  return (
    <figure>
      <pre>
        <code>{example.trimEnd()}</code>
      </pre>
      <figcaption>
        Save this as an HTML file and serve it over HTTPS or from localhost.
      </figcaption>
    </figure>
  );
}
