export function IdentitySharing() {
  return (
    <dl className='space-y-2 border-l-2 border-orange-600 pl-3 text-sm'>
      <div>
        <dt className='font-semibold'>On this device</dt>
        <dd>
          Your browser derives the signing key from your words and optional
          password. Both stay on this device.
        </dd>
      </div>
      <div>
        <dt className='font-semibold'>Named-room server and peers</dt>
        <dd>
          The server sends a fresh challenge. Your browser returns a signature
          and its public key. Peers use that public key to verify your
          connection. Your signing key stays in the browser.
        </dd>
      </div>
    </dl>
  );
}
