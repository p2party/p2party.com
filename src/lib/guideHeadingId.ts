// These fragments are published in older wallets, operator guides, status
// lines and field notes, under headings that have since been renamed.
const publishedIds: Readonly<Record<string, string>> = {
  "Peer-hosted rooms": "private-groups",
  "Who sees what": "what-others-can-observe",
  "Testnet upgrade at height 4": "testnet-1-upgrade-at-height-4",
  "What the testnet still needs": "what-hazel-still-needs",
  "Sign a testnet payment": "sign-an-upgraded-testnet-1-payment",
  "Using your wallet after a network upgrade": "upgrading-an-existing-unit",
  "November 30 · A second validator checks the testnet":
    "november-30-a-second-validator-checks-hazel",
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
