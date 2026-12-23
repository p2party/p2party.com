/**
 * Draw black modules at an integer scale, leaving the full white quiet zone
 * and every data and alignment module clear for the phone's camera. Render
 * offscreen first so the library's inline size does not override the dialog's
 * responsive dimensions. No canvas readback or export permission is needed.
 */
export const drawInviteQr = async (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  inviteUrl: string,
  stillWanted: () => boolean = () => true,
): Promise<boolean> => {
  const { toCanvas } = await import("qrcode");
  if (!stillWanted()) return false;
  const qr = await toCanvas(inviteUrl, {
    margin: 4,
    scale: 10,
    errorCorrectionLevel: "M",
  });
  if (!stillWanted()) return false;
  if (canvas.width !== qr.width) canvas.width = canvas.height = qr.width;
  ctx.drawImage(qr, 0, 0);
  return true;
};
