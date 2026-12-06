import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";

import { RoomEntry } from "../src/components/RoomEntry";

describe("the Join room form, pre-rendered", () => {
  test("Join room waits for the page's script", () => {
    // A press before hydration would submit natively and lose the words.
    const html = renderToString(
      <MemoryRouter>
        <RoomEntry />
      </MemoryRouter>,
    );
    const join = /<button[^>]*type="submit"[^>]*>Join room<\/button>/u.exec(
      html,
    );
    expect(join?.[0]).toContain("disabled");
  });
});
