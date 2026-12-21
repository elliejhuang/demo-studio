// The playhead in the gap between two clips. The gap is drawn either side of the join; its first half belongs to the
// clip before (the playhead holds on that clip's last frame), its second half to the clip after (it snaps to its
// first frame). `cut` is the project time of the join, `frame` the length of one frame.
export const GAP_FRAME = 1 / 30

export function gapSnap(t: number, cut: number, frame = GAP_FRAME, prevStart = -Infinity): number {
  return t < cut ? Math.max(cut - frame, prevStart) : cut
}
