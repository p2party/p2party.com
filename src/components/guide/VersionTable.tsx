import { releases, versionRange } from "../../lib/releases";

/** Which SDK releases speak which protocols, from releases.json. */
export function VersionTable() {
  return (
    <table>
      <caption className='sr-only'>
        SDK releases and the protocols they speak
      </caption>
      <thead>
        <tr>
          <th scope='col'>SDK</th>
          <th scope='col'>Message protocol</th>
          <th scope='col'>Signaling protocol</th>
          <th scope='col'>Signaling server</th>
        </tr>
      </thead>
      <tbody>
        {releases.compatibility.map((row) => (
          <tr key={row.sdk.join()}>
            <td>{versionRange(row.sdk)}</td>
            <td>v{row.messageProtocol}</td>
            <td>v{row.signalingProtocol}</td>
            <td>{versionRange(row.server)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
