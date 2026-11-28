import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";

import { IdentityKeyNote } from "../src/components/alerts/IdentityKeyNote";

const root = join(import.meta.dir, "..");
const words = (html: string) =>
  html
    .replace(/<!-- -->/gu, "")
    .replace(/<[^>]*>/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

describe("the client says only what it can know about a person's key", () => {
  // A contact is looked up by the key the sender presents, so a changed key
  // finds no contact: there is no state in which "this contact's key has
  // changed" could be shown. What can be shown is whether this key was saved.
  test("a saved key: the name it was saved under, and why", () => {
    expect(words(renderToString(<IdentityKeyNote savedName='Alice' />))).toBe(
      "This person is shown as Alice because they present the key you saved under that name.",
    );
  });

  test("an unsaved key: shown as unknown, in plain words", () => {
    const text = words(renderToString(<IdentityKeyNote />));
    expect(text).toBe(
      "This person is shown as unknown because they present a key you have not saved.",
    );
    expect(text).not.toMatch(/changed|impersonat|warning|danger/iu);
  });

  test("the Verify dialog and the sender menu both say it", () => {
    for (const file of [
      "src/components/alerts/VerifyIdentityAlert.tsx",
      "src/components/MessageItem/MessageSenderDropdown.tsx",
    ])
      expect({
        file,
        uses: /<IdentityKeyNote\b/u.test(
          readFileSync(join(root, file), "utf8"),
        ),
      }).toEqual({ file, uses: true });
  });
});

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
      // VerifyIdentityAlert's branch that could never be reached.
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
