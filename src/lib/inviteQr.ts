import { LOGO } from "./logo";

/**
 * The room invitation as a QR code, drawn the one way the site draws it: a
 * high-contrast code on white with a small cat emblem. Every room
 * invitation's code is drawn with this, so a code scanned anywhere on the site
 * is the same picture.
 */

const QR_SIZE = 1024;
/** A loop of codes redraws many times a second, so each is drawn smaller. */
export const FRAME_QR_SIZE = 640;

const drawCanvas = (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  qrCanvas: HTMLCanvasElement,
  logoImage?: HTMLImageElement,
) => {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, "#eb5e28");
  gradient.addColorStop(1, "#252422");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const qrSize = canvas.width * 0.96;
  const qrX = (canvas.width - qrSize) / 2;
  const qrY = (canvas.height - qrSize) / 2;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  if (logoImage) {
    const center = canvas.width / 2;
    const logoSize = canvas.width * 0.09;
    ctx.drawImage(
      logoImage,
      center - logoSize / 2,
      center - logoSize / 2,
      logoSize,
      logoSize,
    );
  }
};

let logo: Promise<HTMLImageElement> | undefined;

const loadLogo = (): Promise<HTMLImageElement> =>
  (logo ??= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => {
      logo = undefined;
      reject(new Error("Could not load room logo"));
    };
    image.src = LOGO;
  }));

/**
 * Draw the invitation onto `canvas`, unless `stillWanted` says by then that
 * the caller has moved on (a dialog closed, the link changed). Returns whether
 * it drew. Display needs drawing only: exporting an intermediate PNG would
 * make Firefox ask for canvas-extraction permission before the invitation can
 * be shown, so readback belongs to downloading.
 */
export const drawInviteQr = async (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  inviteUrl: string,
  stillWanted: () => boolean = () => true,
  size = QR_SIZE,
): Promise<boolean> => {
  const qrCanvas = document.createElement("canvas");
  const [, logoImage] = await Promise.all([
    import("qrcode").then(({ toCanvas }) =>
      toCanvas(qrCanvas, inviteUrl, {
        margin: 4,
        width: size,
        errorCorrectionLevel: "M",
        color: { dark: "#252422", light: "#fff" },
      }),
    ),
    LOGO ? loadLogo() : Promise.resolve(undefined),
  ]);
  if (!stillWanted()) return false;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  drawCanvas(canvas, ctx, qrCanvas, logoImage);
  return true;
};
