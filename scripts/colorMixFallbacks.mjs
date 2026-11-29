// All browsers in BROWSER_TARGET implement this particular feature query.
// Use the PostCSS tree so escaped strings, data URLs and nested rules keep
// their normal CSS syntax and cascade order.
const supportedColorMix =
  /^\(\s*color\s*:\s*color-mix\(\s*in\s+lab\s*,\s*red\s*,\s*red\s*\)\s*\)$/iu;

export const colorMixFallbacks = {
  postcssPlugin: "supported-color-mix",
  OnceExit(root) {
    root.walkAtRules("supports", (block) => {
      if (!supportedColorMix.test(block.params) || !block.nodes) return;
      for (const rule of block.nodes) {
        if (rule.type !== "rule") continue;
        let earlier = block.prev();
        // The replacement colours win in this scope. Leave declarations in
        // other rules, cascade layers and other conditions alone.
        while (
          earlier &&
          !(earlier.type === "rule" && earlier.selector === rule.selector)
        )
          earlier = earlier.prev();
        if (!earlier) continue;
        for (const declaration of [...earlier.nodes]) {
          if (
            declaration.type === "decl" &&
            rule.nodes.some(
              (next) =>
                next.type === "decl" &&
                next.prop === declaration.prop &&
                (next.important || !declaration.important),
            )
          )
            declaration.remove();
        }
        if (!earlier.nodes.length) earlier.remove();
      }
      block.replaceWith(...block.nodes.slice());
    });
  },
};
