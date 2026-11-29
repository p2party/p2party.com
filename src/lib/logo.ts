// The wallet build writes the same content-addressed artwork used by the
// site favicon, app header and QR canvas. The standalone UI fixtures use
// the source file directly.
declare const __SITE_LOGO_URL__: string;
export const LOGO =
  typeof __SITE_LOGO_URL__ === "string" ? __SITE_LOGO_URL__ : "/logo-cat.svg";
export const LOGO_TIGHT = LOGO + "#svgView(viewBox(210,45,591,837))";
