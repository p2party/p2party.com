import {
  deriveNamedRoom,
  createNamedRoom,
  setWasmSourceUrl,
} from "p2party/session";
import { SELF_HOSTED_WASM_PATH } from "./wasm";
import type { NamedInviteRequest } from "./namedRoom";

setWasmSourceUrl(new URL(SELF_HOSTED_WASM_PATH, self.location.href));
self.onmessage = async ({ data }: MessageEvent<NamedInviteRequest>) => {
  try {
    let result;
    if (data.create) {
      result = await createNamedRoom(data.name);
    } else {
      const words = data.words
        .normalize("NFKC")
        .toLowerCase()
        .trim()
        .split(/[\s\p{Pd}_]+/u);
      if (words.length !== 4) throw Error("Enter the four PIN words in order.");
      const phrase = words.join(" ");
      result = { ...(await deriveNamedRoom(data.name, phrase)), words: phrase };
    }
    const { capability, pin, name, words } = result;
    self.postMessage(
      { name, words, capability, pin },
      { transfer: [capability.buffer, pin.buffer] },
    );
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error ? error.message : "Could not open the room.",
    });
  }
};
