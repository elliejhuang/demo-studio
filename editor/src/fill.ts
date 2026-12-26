// The blurred copy of a clip behind it, when its shape isn't the frame's: its picture,
// cropped to the canvas's shape (the canvas is blurred by CSS).
export function drawFill(fill: HTMLCanvasElement, v: HTMLVideoElement) {
  if (v.readyState < 2 || !v.videoWidth) return
  const fctx = fill.getContext('2d')!
  const va = v.videoWidth / v.videoHeight
  const fa = fill.width / fill.height
  let sw = v.videoWidth
  let sh = v.videoHeight
  if (va > fa) sw = sh * fa
  else sh = sw / fa
  fctx.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, fill.width, fill.height)
}
