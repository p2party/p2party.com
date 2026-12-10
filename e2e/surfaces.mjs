// What a page paints behind its content, for the runners that look at the
// site in a browser. The site's surfaces are white in a light theme and black
// in a dark one, so a grey that is neither, such as the page's old off-white
// sidebar, is a surface that does not match the page around it.

/**
 * Every visible element that paints a background of its own, with the colour
 * that shows once the layers beneath it are composited over the page's
 * canvas. `canvas` is what the browser paints behind the whole page, which a
 * rubber-banding scroll shows past its edge. Disabled controls keep a tint of
 * their own: it is how they say they are unavailable.
 */
export const paintedSurfaces = (page) =>
  page.evaluate(() => {
    const pixel = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    const paint = (layers) => {
      pixel.clearRect(0, 0, 1, 1);
      for (const css of layers) {
        // An unparsable colour leaves the last valid one in place.
        pixel.fillStyle = "rgba(0, 0, 0, 0)";
        pixel.fillStyle = css;
        pixel.fillRect(0, 0, 1, 1);
      }
      return [...pixel.getImageData(0, 0, 1, 1).data];
    };
    const probe = document.createElement("div");
    probe.style.background = "Canvas";
    document.body.append(probe);
    const canvas = getComputedStyle(probe).backgroundColor;
    probe.remove();

    const colourAt = (element) => {
      const layers = [canvas];
      for (let node = element; node; node = node.parentElement)
        layers.splice(1, 0, getComputedStyle(node).backgroundColor);
      return paint(layers).slice(0, 3);
    };
    const nameOf = (element) => {
      const label = element.getAttribute("aria-label");
      const classes = [...element.classList].slice(0, 3).join(".");
      return (
        element.localName +
        (classes ? "." + classes : "") +
        (label ? `[${label}]` : "")
      );
    };
    const onScreen = (element) => {
      const { width, height, top, left } = element.getBoundingClientRect();
      // Status dots and the like are indicators, not surfaces.
      return (
        width >= 12 &&
        height >= 12 &&
        top < innerHeight &&
        left < innerWidth &&
        top + height > 0 &&
        left + width > 0 &&
        (element.checkVisibility?.({
          opacityProperty: true,
          visibilityProperty: true,
        }) ??
          true)
      );
    };

    const surfaces = new Map();
    const elements = [
      document.documentElement,
      ...document.body.querySelectorAll("*"),
    ];
    for (const element of elements) {
      if (element.closest("svg, canvas, img, video, iframe")) continue;
      if (element.matches(":disabled, [aria-disabled='true']")) continue;
      const own = paint([getComputedStyle(element).backgroundColor])[3];
      if (own === 0) continue;
      if (!onScreen(element)) continue;
      // A scrim dims the page behind a drawer or a dialog; it is not a surface.
      const { width, height } = element.getBoundingClientRect();
      if (own < 255 && width >= innerWidth * 0.9 && height >= innerHeight * 0.9)
        continue;
      const key = nameOf(element);
      if (!surfaces.has(key)) surfaces.set(key, colourAt(element));
    }
    // The root's background, or the body's where the root has none, is what
    // the browser paints across the whole canvas.
    const root = getComputedStyle(document.documentElement).backgroundColor;
    const body = getComputedStyle(document.body).backgroundColor;
    return {
      canvas: paint([canvas, paint([root])[3] ? root : body]).slice(0, 3),
      surfaces: [...surfaces].map(([name, rgb]) => ({ name, rgb })),
    };
  });

const isGrey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) <= 16;
const isPure = ([r, g, b]) =>
  Math.min(r, g, b) >= 254 || Math.max(r, g, b) <= 1;

/**
 * The surfaces on the page that are a grey neither white nor black, and the
 * canvas if it is one, named for the view that `label` says. Colours with a
 * hue, the orange accent and status dots, are not surfaces of the page's
 * palette and are left alone. A runner collects these across its views and
 * asserts that the list is empty, so that one run names every offender.
 */
export async function strayGreys(page, label) {
  const { canvas, surfaces } = await paintedSurfaces(page);
  const stray = surfaces.filter(({ rgb }) => isGrey(rgb) && !isPure(rgb));
  const found = stray.map(
    ({ name, rgb }) => `${label}: ${name} is rgb(${rgb.join(", ")})`,
  );
  if (isGrey(canvas) && !isPure(canvas))
    found.push(`${label}: the canvas is rgb(${canvas.join(", ")})`);
  return found;
}
