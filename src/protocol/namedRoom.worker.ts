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
    const result = data.create
      ? await createNamedRoom(data.name)
      : {
          ...(await deriveNamedRoom(data.name, data.words)),
          words: data.words
            .normalize("NFKC")
            .toLowerCase()
            .trim()
            .split(/[\s\p{Pd}_]+/u)
            .slice(0, 4)
            .join(" "),
        };
    const { capability, pin, checkWord, name: canonical, words: four } = result;
    self.postMessage(
      { name: canonical, words: four, checkWord, capability, pin },
      { transfer: [capability.buffer, pin.buffer] },
    );
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error ? error.message : "Could not open the room.",
    });
  }
};
