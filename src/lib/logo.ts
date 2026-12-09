// The wallet build writes the same content-addressed artwork used by the
// app header and QR canvas; scripts/siteLogo.mts draws the favicon from it.
// The standalone UI fixtures use the source file directly.
declare const __SITE_LOGO_URL__: string;
export const LOGO =
  typeof __SITE_LOGO_URL__ === "string" ? __SITE_LOGO_URL__ : "/logo-cat.svg";
/** The cat alone, without the artwork's margins. Empty where a build
 * carries no artwork: the saved client requests nothing, images included. */
export const LOGO_TIGHT = LOGO && LOGO + "#svgView(viewBox(210,45,591,837))";
