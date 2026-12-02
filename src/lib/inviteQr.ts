import { LOGO } from "./logo";

/**
 * The room invitation as a QR code, drawn the one way the site draws it: a
 * high-contrast code on white with a small cat emblem. The share dialog and
 * the panel a room shows while its creator is alone both draw with this, so a
 * code scanned from either is the same picture.
 */

const QR_SIZE = 1024;

const drawCanvas = (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  qrCanvas: HTMLCanvasElement,
  logoImage: HTMLImageElement,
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

  const center = canvas.width / 2;
  const logoSize = canvas.width * 0.09;
  ctx.drawImage(
    logoImage,
    center - logoSize / 2,
    center - logoSize / 2,
    logoSize,
    logoSize,
  );
};

const loadImage = (src: string, label: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${label}`));
    image.src = src;
  });

/** The canvas size the code is drawn at; CSS scales it down. */
export const INVITE_QR_PIXELS = QR_SIZE;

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
): Promise<boolean> => {
  const qrCanvas = document.createElement("canvas");
  const [, logoImage] = await Promise.all([
    import("qrcode").then(({ toCanvas }) =>
      toCanvas(qrCanvas, inviteUrl, {
        margin: 4,
        width: QR_SIZE,
        errorCorrectionLevel: "M",
        color: { dark: "#252422", light: "#fff" },
      }),
    ),
    loadImage(LOGO, "room logo"),
  ]);
  if (!stillWanted()) return false;
  canvas.width = canvas.height = QR_SIZE;
  drawCanvas(canvas, ctx, qrCanvas, logoImage);
  return true;
};
