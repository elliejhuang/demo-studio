// One box on the canvas. A clip in a device frame (Browser, iPad, iPhone) is drawn by the frame itself, which carries
// the window's radius and shadow. The box the clip sits in (a layout box, an end transition) must not paint a
// second one behind it.
export function boxPaints(clip: { cover: { enabled: boolean }; device?: unknown }): boolean {
  return !clip.cover.enabled && !clip.device
}
