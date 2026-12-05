import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

describe("no promise of a key-change notice is left in the client", () => {
  test("the removed warning and the identity dialogs' promises are gone from src/", () => {
    const sources = (directory: string): string[] =>
      readdirSync(join(root, directory), { withFileTypes: true }).flatMap(
        (entry) =>
          entry.isDirectory()
            ? sources(join(directory, entry.name))
            : [join(directory, entry.name)],
      );
    const removed = [
      // A verify dialog's branch that could never be reached.
      /identity key has changed/iu,
      /saved a different key/iu,
      /impersonation attempt/iu,
      /storedPublicKey/u,
      // RestoreIdentityAlert and IdentityBackupAlert: nobody is told.
      /will be told/iu,
      /told your identity key changed/iu,
      /told it changed/iu,
      /asked\s+to\s+verify\s+you\s+again/iu,
      /have to verify you again/iu,
    ];
    const found = sources("src").flatMap((file) => {
      const text = readFileSync(join(root, file), "utf8").replace(/\s+/gu, " ");
      return removed
        .filter((pattern) => pattern.test(text))
        .map((pattern) => `${file} ${String(pattern)}`);
    });
    expect(found).toEqual([]);
  });

  test("the identity dialogs say what happens instead", () => {
    for (const file of [
      "src/components/alerts/RestoreIdentityAlert.tsx",
      "src/components/alerts/IdentityBackupAlert.tsx",
    ]) {
      const text = readFileSync(join(root, file), "utf8").replace(/\s+/gu, " ");
      expect({ file, says: /someone they have not saved/u.test(text) }).toEqual(
        {
          file,
          says: true,
        },
      );
    }
  });
});
