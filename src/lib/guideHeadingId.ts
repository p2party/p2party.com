// These fragments are published in older wallets and operator guides.
const publishedIds: Readonly<Record<string, string>> = {
  "Peer-hosted groups": "private-groups",
  "Hazel upgrade at height 4": "testnet-1-upgrade-at-height-4",
  "Sign a Hazel payment": "sign-an-upgraded-testnet-1-payment",
  "Using your wallet after a network upgrade": "upgrading-an-existing-unit",
};

export function guideHeadingId(title: string) {
  return (
    publishedIds[title] ??
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-$/, "")
  );
}
