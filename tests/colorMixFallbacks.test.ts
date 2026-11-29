import { expect, test } from "bun:test";
import postcss from "postcss";
import { colorMixFallbacks } from "../scripts/colorMixFallbacks.mjs";

test("optimizes only the supported colour test inside its cascade layer", async () => {
  const supported = "@supports (color:color-mix(in lab, red, red))";
  const css = `@layer theme{.a{color:red;background:black!important;content:"a;b}"}
    ${supported}{.a{color:blue;background:white}}}
    @supports (color:other(x)){.a{color:orange}}`;
  const { css: result } = await postcss([colorMixFallbacks]).process(css, {
    from: undefined,
  });
  expect(result).not.toContain("color:red");
  expect(result).not.toContain(supported);
  expect(result).toContain("background:black!important");
  expect(result).toContain('content:"a;b}"');
  expect(result).toContain("@supports (color:other(x))");
});
