## Report a vulnerability

Please do not open a public issue for a vulnerability that has not been disclosed yet. Email [security@p2party.com](mailto:security@p2party.com) with:

- the affected commit, package version, runtime or service address;
- the steps that reproduce it, or a proof of concept;
- what you expect an attacker could do with it; and
- whether you want to be credited.

Use made-up identities, room links, PINs and files in your reproduction. Do not attach a real identity secret, room PIN, `.env` file, relay secret, production database or anyone else’s captured traffic. Ask [security@p2party.com](mailto:security@p2party.com) for the current encryption key before you send anything sensitive.

We will acknowledge your report, work with you to confirm and fix the problem, and agree with you when to publish. Please give a fix time to reach people’s browsers before you publish details. [The SDK’s security policy](https://github.com/p2party/p2party-js/blob/master/SECURITY.md)

## Good-faith research

You are welcome to test p2party’s security on rooms, identities and wallets you created yourself. If you follow this policy, do not access other people’s data and do not disrupt the service for others, we will not treat your research as a breach of our [Terms of Service](/terms-of-service/).

## Audit status

No independent audit has been completed. The protocol, the SDK and the signaling server are published so that anyone can check them, and their own tests are described in each repository. That is not the same as a review by an independent security firm. [Roadmap](/roadmap/#next-milestones)

## What is protected

The table sums up what p2party protects today, against whom, and where each point is explained in full. “Signaling” is the service that introduces browsers to each other. A relay (TURN) carries encrypted traffic between two browsers that cannot connect directly.

Safety numbers are a number your browser computes from your identity key and another person’s. You read them to each other in person or on a call where you recognise their voice; if they match, no one is sitting between you. In a room, open a person’s message menu and choose **Verify identity**.

A reload or a replacement peer connection starts a fresh session. A phone waking from sleep or a signaling restart requires a fresh check if the browsers replace their connection. After a comparison, save the verified key as a contact. Enable **Connect only with known peers** in room settings to refuse connections from unfamiliar keys. This setting is off by default. [SDK session and identity security](https://github.com/p2party/p2party-js/blob/master/docs/protocol-v4-security.md)

A cell is one fixed-size encrypted chunk sent between peers.

| What                                             | Protection    | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Message and file content                         | Partly        | Messages and files are encrypted between browsers, so the relay and anyone watching the network cannot read them. A dishonest signaling operator, which hands each browser the other’s key, could swap in its own keys and read what you send. Matching safety numbers show that no one sat between you in the session in which you compare; the app does not warn you if a key changes later. [Sending a message](/protocol/#sending-and-recovering-a-message) |
| Who is in a room with whom                       | Not protected | The signaling service records which identity keys are in which room, and when they connect and disconnect. [Privacy policy, section 3](/privacy-policy/#section-3)                                                                                                                                                                                                                                                                                              |
| IP addresses                                     | Not protected | The signaling service sees the address you connect from. A direct connection shows it to the other browsers in the room, and a relay sees it while it carries your traffic. [Privacy policy, section 3](/privacy-policy/#section-3)                                                                                                                                                                                                                             |
| Timing and sizes                                 | Partly        | Every encrypted cell is the same size, but an observer can still count cells and see when they are sent. A room can use a fixed sending rhythm; its effect on real networks has not been measured. [What others can observe](/protocol/#what-others-can-observe)                                                                                                                                                                                                |
| A compromised device or browser                  | Not protected | Your identity key, saved rooms and messages are kept in browser storage, where a compromised browser, extension or device can read them. [Privacy policy, section 3](/privacy-policy/#section-3)                                                                                                                                                                                                                                                                |
| A quantum computer later: message content        | Partly        | Session keys depend on both a classical exchange (X25519) and a post-quantum one (ML-KEM), so breaking X25519 alone does not recover them. After a stolen session key, only the next post-quantum refresh shuts out an attacker who can break X25519. [Sending a message](/protocol/#sending-and-recovering-a-message)                                                                                                                                          |
| A quantum computer later: who you are talking to | Not protected | Browsers prove who they are with Ed25519 signatures, which are not post-quantum. A computer able to forge them could pretend to be a peer in a new session. [Sending a message](/protocol/#sending-and-recovering-a-message)                                                                                                                                                                                                                                    |
| The signaling operator                           | Partly        | If it only watches, it cannot read messages, but it sees room membership, identity keys, IP addresses and timing. A dishonest operator could swap in its own keys and read what you send. Comparing safety numbers detects this only in the session in which you compare, and the app does not warn you when a person’s key differs from last time. [Privacy policy, section 3](/privacy-policy/#section-3)                                                     |
| The relay (TURN) operator                        | Partly        | It carries only encrypted traffic, but it sees your IP address, when you connect and how much data passes through. [Privacy policy, section 3](/privacy-policy/#section-3)                                                                                                                                                                                                                                                                                      |
| A room member                                    | Not protected | A member reads what is sent to them and sees who else is in the room and when they join and leave. A guest needs the two-word name and four-word PIN. A name-only link still requires the PIN. Older capability-only invitations admit whoever holds them. [Joining a room](/protocol/#joining-a-room)                                                                                                                                                          |

For the full boundary, including what is a guarantee and what is not yet, read the SDK’s [security boundary](https://github.com/p2party/p2party-js/blob/master/docs/protocol-v4-security.md).

## If an algorithm weakens

The assessed effect depends on what can be forged or recovered at the deployed parameters. A classical advance, an AI-assisted result, a quantum attack or an implementation flaw can each justify retiring a dependency. The release policy treats room identity, key agreement and ledger ownership separately. Ed25519 is the shared classical identity dependency for all room profiles. [Policy, migration and remaining identity work](/protocol/#retiring-cryptographic-algorithms) · [Research and cited papers](/blog/ai-math-and-p2party-keys/)
