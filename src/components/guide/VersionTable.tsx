import { releases, versionRange } from "../../lib/releases";

/**
 * Which SDK releases speak which protocols, from releases.json. Until the
 * current signaling server is on our hosts, its row says so, as the roadmap
 * does.
 */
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
        {releases.compatibility.map((row, index) => (
          <tr key={row.sdk.join()}>
            <td>
              {row.package} {versionRange(row.sdk)}
            </td>
            <td>v{row.messageProtocol}</td>
            <td>v{row.signalingProtocol}</td>
            <td>
              {versionRange(row.server)}
              {index === 0 &&
                !releases.signaling.deployed &&
                " (ready, not deployed)"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
