export type Point = readonly [
  x: number,
  y: number,
  label: string,
  detail?: string,
];
export type Edge = readonly [from: number, to: number];
export interface Frame {
  title: string;
  detail: string;
  value: string;
  nodes: Point[];
  edges: Edge[];
  active: number[];
  focus?: number[];
  waves?: number[][];
}
export interface Story {
  id: string;
  label: string;
  context: string;
  frames: Frame[];
  sources: [string, string][];
}

// Coordinates are proportions of the illustration. Edge order preserves the direction
// of the message, hash input or DAG parent reference shown in each frame.
const peers: Point[] = [
  [0.19, 0.7, "Alice", "browser"],
  [0.5, 0.22, "Signaling", "first exchange only"],
  [0.81, 0.7, "Bob", "browser"],
];
const peerEdges: Edge[] = [
  [0, 1],
  [2, 1],
  [0, 2],
  [2, 0],
];
const unit: Point[] = [
  [0.18, 0.69, "Input", "unspent unit"],
  [0.5, 0.22, "Signed move", "one input"],
  [0.82, 0.69, "Output", "new unit"],
];
const unitEdges: Edge[] = [
  [0, 1],
  [1, 2],
];
const pay: Point[] = [
  [0.18, 0.69, "Sender", "wallet"],
  [0.5, 0.22, "Validator", "public history"],
  [0.82, 0.69, "Recipient", "wallet"],
];
const payEdges: Edge[] = [
  [2, 0],
  [0, 1],
  [2, 1],
  [1, 2],
];
const firstTree: Point[] = [
  [0.13, 0.79, "H(n₀)"],
  [0.41, 0.79, "H(pk₀)"],
  [0.27, 0.49, "Owner 0"],
  [0.75, 0.49, "v₋₁", "initial root"],
  [0.51, 0.17, "v₀", "unit root"],
];
const treeEdges: Edge[] = [
  [0, 2],
  [1, 2],
  [2, 4],
  [3, 4],
];
const historyTree: Point[] = [
  [0.13, 0.8, "Owner 0"],
  [0.4, 0.8, "v₋₁"],
  [0.26, 0.56, "v₀"],
  [0.54, 0.56, "Owner 1"],
  [0.4, 0.33, "v₁"],
  [0.72, 0.33, "Owner 2"],
  [0.57, 0.11, "v₂"],
];
const historyEdges: Edge[] = [
  [0, 2],
  [1, 2],
  [3, 4],
  [2, 4],
  [5, 6],
  [4, 6],
];
const nativeOwner: Point[] = [
  [0.14, 0.73, "Suite", "1 byte"],
  [0.5, 0.73, "H(nonce)", "64 bytes"],
  [0.86, 0.73, "H(pk)", "64 bytes"],
  [0.5, 0.25, "unit/owner", "64-byte commitment"],
];
const nativeEdges: Edge[] = [
  [0, 3],
  [1, 3],
  [2, 3],
];
const proposals: Point[] = [
  [0.21, 0.19, "A₁"],
  [0.21, 0.5, "B₁"],
  [0.21, 0.81, "C₁"],
  [0.5, 0.19, "A₂"],
  [0.5, 0.5, "B₂"],
  [0.5, 0.81, "C₂"],
  [0.79, 0.19, "A₃"],
  [0.79, 0.5, "B₃"],
  [0.79, 0.81, "C₃"],
];
const parents: Edge[] = [
  [3, 0],
  [3, 1],
  [3, 2],
  [4, 0],
  [4, 1],
  [4, 2],
  [5, 0],
  [5, 1],
  [5, 2],
  [6, 3],
  [6, 4],
  [6, 5],
  [7, 3],
  [7, 4],
  [7, 5],
  [8, 3],
  [8, 4],
  [8, 5],
];
const votes: Point[] = [
  [0.13, 0.77, "A", "weight 4"],
  [0.38, 0.77, "B", "weight 4"],
  [0.63, 0.77, "C", "weight 4"],
  [0.88, 0.77, "D", "weight 2"],
  [0.5, 0.25, "Proposal", "availability votes"],
];
const voteEdges: Edge[] = [
  [0, 4],
  [1, 4],
  [2, 4],
  [3, 4],
];
const counter: Point[] = [
  [0.16, 0.7, "Payer", "carries opening"],
  [0.5, 0.23, "Validators", "funding proof"],
  [0.84, 0.7, "Shop", "holds key"],
];
const counterEdges: Edge[] = [
  [0, 1],
  [1, 0],
  [0, 2],
  [2, 1],
];
const conflict: Point[] = [
  [0.17, 0.25, "Shop", "offline"],
  [0.17, 0.75, "Café", "other payee"],
  [0.77, 0.5, "Testnet", "one unspent unit"],
];
const conflictEdges: Edge[] = [
  [0, 2],
  [1, 2],
];
const delegation: Point[] = [
  [0.19, 0.72, "Member", "voting unit"],
  [0.8, 0.72, "Delegate", "fresh key"],
  [0.5, 0.22, "Ledger", "public proofs"],
];
const delegationEdges: Edge[] = [
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 0],
];
export const ordinaryOfflineSpend: Story = {
  id: "handoff",
  label: "At an offline counter",
  context: "Ordinary signed transfer · testnet rules",
  frames: [
    {
      title: "The shop receives a signed payment",
      detail:
        "Both people are offline. The payer signs an instruction to send one unit to the shop. The shop has a signature, and the ledger still shows the original unit.",
      value: "At the counter · awaiting settlement",
      nodes: conflict,
      edges: conflictEdges,
      active: [],
      focus: [0],
    },
    {
      title: "The same owner signs for a café",
      detail:
        "A second instruction can carry a genuine signature from the same wallet. Neither disconnected recipient can see what the other one holds.",
      value: "One input · two different destinations",
      nodes: conflict,
      edges: conflictEdges,
      active: [],
      focus: [0, 1],
    },
    {
      title: "One payment reaches settlement first",
      detail:
        "In this example the testnet accepts the café’s payment first. It records the receipt and consumes the input together. Signing earlier gives the shop no priority.",
      value: "The café receives the unit",
      nodes: conflict,
      edges: conflictEdges,
      active: [1],
    },
    {
      title: "The shop discovers the conflict",
      detail:
        "When the shop submits its payment, the validator finds the input already spent. Reversing the order of valid settlement would reverse who gets paid. Repeating the exact accepted payment yields the original receipt.",
      value: "Shop received 0 · café received 1",
      nodes: conflict,
      edges: conflictEdges,
      active: [0],
    },
  ],
  sources: [
    ["Testnet settlement rules", "#when-both-wallets-are-offline"],
    ["Explore a receipt", "/explorer/testnet/"],
  ],
};
export const stories: Story[] = [
  {
    id: "rooms",
    label: "Encrypted rooms",
    context: "One room · words and a PIN · peer v4",
    frames: [
      {
        title: "Find the other browser",
        detail:
          "Alice keeps her room’s words available at the signaling server. Bob types the words and PIN, and his browser turns them into a SHA-512 locator with Argon2id and knocks. The server relays the first exchange and never sees the member list.",
        value: "Signaling protocol 8 · SHA-512 locator · no member list",
        nodes: peers,
        edges: peerEdges,
        active: [0, 1],
      },
      {
        title: "Agree on a shared secret",
        detail:
          "Through the server the browsers combine X25519 three-DH with ML-KEM-1024, and CPace proves that both know the PIN. Alice then admits Bob over a direct link of their own, and the room certifies his seat.",
        value: "Hybrid key agreement · PIN proof · certified seat",
        nodes: peers,
        edges: peerEdges,
        active: [2, 3],
      },
      {
        title: "Send encrypted cells",
        detail:
          "Alice takes one of Bob’s single-use X25519, ML-KEM-1024 and HQC-5 prekeys and derives a content key for Bob alone. She seals his copy with AES-256-GCM into fixed-size cells. Anyone else gets a copy under their own key.",
        value: "65,490 bytes per encrypted cell",
        nodes: peers,
        edges: peerEdges,
        active: [2],
      },
      {
        title: "Verify and reassemble",
        detail:
          "Bob opens his copy and checks Alice’s signature. For a file he checks each chunk against her signed SHA-512 Merkle root, whoever delivered it, and assembles the file once every chunk verifies.",
        value: "Checked chunks → complete message",
        nodes: peers,
        edges: [],
        active: [],
        focus: [2],
      },
    ],
    sources: [
      ["Peer protocol and recovery", "#sending-and-recovering-a-message"],
      ["Try the handshake", "/session-lab/"],
    ],
  },
  {
    id: "ledger",
    label: "Testnet ledger",
    context: "Public testnet · single operator",
    frames: [
      {
        title: "Start with an unspent unit",
        detail:
          "The testnet started with 128 valueless units. Each has an output ID, a weight and an owner commitment. This example follows one unit of weight one.",
        value: "Input · 1 P2PARTY",
        nodes: unit,
        edges: unitEdges,
        active: [],
        focus: [0],
      },
      {
        title: "Authorize the next owner",
        detail:
          "The sender signs a move that names the input, chain, weight, expiry and recipient’s fresh commitment. The input’s suite selects ML-DSA-65 or SLH-DSA-SHA2-192s.",
        value: "One signed instruction · one destination",
        nodes: unit,
        edges: unitEdges,
        active: [0],
      },
      {
        title: "Check and order the spend",
        detail:
          "The public validator checks the signature and opening, confirms the input is unspent and the destination unused, and enforces the weight and expiry. An accepted move receives a place in the ordered history.",
        value: "An invalid spend leaves the unit available",
        nodes: unit,
        edges: [],
        active: [],
        focus: [1],
      },
      {
        title: "Replace the input with its output",
        detail:
          "The previous output becomes spent. The signed move and output index determine a new ID. Anyone can follow that public link, and the recipient can recognize the new commitment.",
        value: "1 P2PARTY in → 1 P2PARTY out",
        nodes: unit,
        edges: unitEdges,
        active: [1],
      },
    ],
    sources: [
      ["Follow a real transfer", "/explorer/testnet/"],
      [
        "Native transfer verifier",
        "https://github.com/p2party/libdemos/blob/94c6e968a7cba8dc30e2d53ca781fbfacb3e97c1/ledger/transfer.c",
      ],
    ],
  },
  {
    id: "commitments",
    label: "Commitment tree",
    context: "Karoukis (2023), Fig. 1 · testnet adaptation",
    frames: [
      {
        title: "Hash the first owner’s two leaves",
        detail:
          "In Figure 1, n₀ is a fresh nonce and pk₀ is the first owner’s public key. Hash each, concatenate the two digests, then hash again to form the owner branch.",
        value: "Owner 0 = H(H(n₀) ∥ H(pk₀))",
        nodes: firstTree,
        edges: treeEdges,
        active: [0, 1],
      },
      {
        title: "Form the first unit root",
        detail:
          "Follow the arrows from the owner branch and the initial root to v₀. The figure starts its history with two copies of H(0). The double bar means concatenation.",
        value: "Figure 1 · v₋₁ = H(H(0) ∥ H(0))",
        nodes: firstTree,
        edges: treeEdges,
        active: [2, 3],
      },
      {
        title: "Follow the same unit across owners",
        detail:
          "Read upward from v₀. Each change adds a fresh owner branch and carries the preceding unit into the new root. The paper’s delegation and reversal rules use information disclosed between participants.",
        value: "Figure 1 · v₀ → v₁ → v₂",
        nodes: historyTree,
        edges: historyEdges,
        active: [0, 1, 2, 3, 4, 5],
        waves: [
          [0, 1],
          [2, 3],
          [4, 5],
        ],
      },
      {
        title: "Compare the native owner commitment",
        detail:
          "On the testnet, a tagged SHA-512 hash binds the signature suite, a hash of the 32-byte nonce and a hash of the public key. The signed spend links to the previous output separately. Coin transfers use a fresh destination.",
        value: "tagged SHA-512(“unit/owner”, suite ∥ H(nonce) ∥ H(pk))",
        nodes: nativeOwner,
        edges: nativeEdges,
        active: [0, 1, 2],
      },
    ],
    sources: [
      [
        "D. Karoukis (2023), §3, Figure 1, p. 7",
        "https://arxiv.org/pdf/2302.14421v2#page=7",
      ],
      [
        "Native owner encoding",
        "https://github.com/p2party/libdemos/blob/94c6e968a7cba8dc30e2d53ca781fbfacb3e97c1/ledger/transfer.c",
      ],
    ],
  },
  {
    id: "voting",
    label: "Community voting",
    context: "Delegative voting · research design",
    frames: [
      {
        title: "Give members a say",
        detail:
          "A cooperative decides who can vote on its next project. In this example each eligible member receives one voting unit. The issuer and eligibility rules are decisions for the cooperative.",
        value: "One member · one voting unit in this example",
        nodes: delegation,
        edges: delegationEdges,
        active: [],
        focus: [0],
      },
      {
        title: "Choose a delegate",
        detail:
          "A member can exercise the unit directly or delegate it. In the paper, a fresh owner commitment links the delegate’s key and nonce to the unit’s previous root.",
        value: "Same voting unit · new commitment",
        nodes: delegation,
        edges: delegationEdges,
        active: [0, 1],
        waves: [[0], [1]],
      },
      {
        title: "Take the delegation back",
        detail:
          "The paper’s reversible delegation retains the evidence needed to reclaim voting power. A community ballot would need a published cutoff and a rule for a vote and a reclaim arriving together.",
        value: "A reclaim must follow the recorded delegation",
        nodes: delegation,
        edges: delegationEdges,
        active: [1, 3],
        waves: [[1], [3]],
      },
      {
        title: "Check one unit once",
        detail:
          "A verifier would check the eligible units, their valid histories and the tally for this proposal. The paper opens commitments during voting. Ballot secrecy and coercion resistance need their own design and evaluation.",
        value:
          "The testnet currently accepts currency payments. Community ballots are proposed.",
        nodes: delegation,
        edges: delegationEdges,
        active: [2],
      },
    ],
    sources: [
      ["Voting and delegation", "#voting-and-delegation"],
      ["Karoukis (2023), original paper", "https://arxiv.org/abs/2302.14421v2"],
    ],
  },
  {
    id: "consensus",
    label: "Validator consensus",
    context: "Local four-process prototype · bonded weight 14",
    frames: [
      {
        title: "Collect availability votes",
        detail:
          "In the local experiment A and B each have four bonded units. They can acknowledge a proposal they have stored, but their combined weight is below the threshold for a certificate.",
        value: "8 of 14 · more than two thirds required",
        nodes: votes,
        edges: voteEdges,
        active: [0, 1],
      },
      {
        title: "Cross the quorum threshold",
        detail:
          "C also stores and signs the proposal. A, B and C now represent twelve of fourteen units. Their availability certificate establishes that a quorum accepted the data. Ordering requires further rounds.",
        value: "12 of 14 · availability certified",
        nodes: votes,
        edges: voteEdges,
        active: [0, 1, 2],
      },
      {
        title: "Connect proposals across rounds",
        detail:
          "Each column is a round. Proposals reference certified parents in the preceding column, forming a directed acyclic graph. The highlighted references show one proposal naming three parents.",
        value: "New proposal → earlier certified parents",
        nodes: proposals,
        edges: parents,
        active: [12, 13, 14],
      },
      {
        title: "Order, execute and certify",
        detail:
          "Later support in the graph can commit an eligible anchor. Validators derive the same order, execute valid spends and sign the resulting height, receipt root and spent-state root. The testnet still uses one public operator.",
        value: "Local pilot · matching order and state",
        nodes: proposals,
        edges: parents,
        active: [3, 4, 5, 10, 13, 16],
        focus: [4],
      },
    ],
    sources: [
      [
        "Voting rules and research references",
        "/whitepaper/#how-validators-agree-on-transaction-order",
      ],
      [
        "Danezis et al. (2022), Narwhal and Tusk",
        "https://arxiv.org/abs/2105.11827v4",
      ],
      [
        "Spiegelman et al. (2022), Bullshark, §2.2",
        "https://arxiv.org/abs/2209.05633v1",
      ],
      [
        "Four-process experiment",
        "https://github.com/p2party/p2party-server/blob/ba6f1d00e8159b05fc9b3ce0b4cdac53dc8d3ddc/tools/ordering/peer-network.md",
      ],
    ],
  },
  {
    id: "receive",
    label: "Offline payments",
    context: "Public testnet · one unit per request",
    frames: [
      {
        title: "Share a backed-up request",
        detail:
          "The recipient saves and checks a wallet backup containing this request’s key and nonce. They give the sender the public payment request and can then close their wallet.",
        value: "Share the suite and full commitment",
        nodes: pay,
        edges: payEdges,
        active: [0],
      },
      {
        title: "Pay while the recipient is offline",
        detail:
          "The sender submits a signed move. The validator can accept and record it while the recipient’s browser is closed. The recipient’s last checked balance can still show the earlier amount.",
        value: "Recipient offline · payment on the ledger",
        nodes: pay,
        edges: payEdges,
        active: [1],
      },
      {
        title: "Reconnect to the validator",
        detail:
          "The recipient opens or restores the backup that contains the request and starts a sync. The wallet obtains the same public history as other readers without sending a list of its receive commitments.",
        value: "Public receipts since the wallet’s trusted checkpoint",
        nodes: pay,
        edges: payEdges,
        active: [2, 3],
      },
      {
        title: "Recognize the payment locally",
        detail:
          "The wallet verifies the history, finds its commitment and counts the output if it remains unspent. It shows the height it checked. If the validator is unreachable, the last checked height still matters.",
        value: "Verified unspent match · +1 P2PARTY in this example",
        nodes: pay,
        edges: [],
        active: [],
        focus: [2],
      },
    ],
    sources: [
      ["Receive and restore a wallet", "/wallet/"],
      ["Inspect public receipts", "/explorer/testnet/"],
    ],
  },
  {
    id: "handoff",
    label: "At an offline counter",
    context: "Prepared payment · local four-validator experiment",
    frames: [
      {
        title: "Set aside one unit for this shop",
        detail:
          "The shop creates a fresh key for this sale. While connected, the payer funds an output that commits to the shop’s public key and a random secret. The payer keeps the secret.",
        value: "The destination is fixed before disconnection",
        nodes: counter,
        edges: counterEdges,
        active: [0],
      },
      {
        title: "Collect proof before going offline",
        detail:
          "Validators certify the executed ledger. The payer takes the certificate and a short inclusion proof to the shop. A second payment from the original input can no longer settle.",
        value: "Certified funding · payer cannot redirect it",
        nodes: counter,
        edges: counterEdges,
        active: [1],
      },
      {
        title: "Hand over the secret at the counter",
        detail:
          "Both devices can be offline. The shop checks the proof against its pinned validator keys, checks its own invoice and records the opening. Presenting the same package again earns no second credit at this till.",
        value: "The shop now has both the opening and its signing key",
        nodes: counter,
        edges: counterEdges,
        active: [2],
      },
      {
        title: "Spend when the shop reconnects",
        detail:
          "The shop signs its own next payment. Learning the opening gives another person no power to sign for the shop. This prototype needs a named recipient in advance and the shop’s intact invoice journal.",
        value: "One prepared payment · one recipient",
        nodes: counter,
        edges: counterEdges,
        active: [3],
      },
    ],
    sources: [
      ["Read the offline experiment", "#when-both-wallets-are-offline"],
      [
        "Bank of England’s offline experiments",
        "https://www.bankofengland.co.uk/report/2025/digital-pound-experiment-report-offline-payments",
      ],
    ],
  },
];
