// Split at scene changes: where to cut a clip, from the scene scores the server finds (a score
// for every frame scoring at least 0.1; see scenesOf in vite.config.ts).

export interface SceneScore {
  t: number // recording time of the first frame of the new shot
  score: number // 0 to 1
}

// How big a change has to be to count: Fewer, normal, More. Measured on a 23-minute video made of
// phone videos joined together, every join checked by eye scored 0.2 or more (0.2 to 0.48, the
// ones between two letterboxed phone videos included), while someone moving in the same shot, a
// hand passing the lens or the phone being turned scored 0.18 or less (most under 0.1); a
// steady pan scores about 0. So 0.2 is the normal level. Fewer (0.3) takes only the clearest
// cuts; More (0.14) also takes cuts between very alike shots, at the risk of a fast movement.
export const SCENE_LEVELS = [0.3, 0.2, 0.14]
export const SCENE_NORMAL = 1
const APART = 0.5 // changes closer together than this are one change (the biggest of them)
const EDGE = 0.3 // and none this close to the clip's trimmed ends

// The recording times to split a clip kept from `from` to `to` at, in order.
export function sceneCuts(list: SceneScore[], level: number, from: number, to: number): number[] {
  const at = SCENE_LEVELS[Math.max(0, Math.min(SCENE_LEVELS.length - 1, level))]
  const kept: SceneScore[] = []
  for (const s of [...list].filter((x) => x.score >= at).sort((a, b) => a.t - b.t)) {
    const last = kept[kept.length - 1]
    if (last && s.t - last.t < APART) {
      if (s.score > last.score) kept[kept.length - 1] = s
    } else kept.push(s)
  }
  return kept.map((s) => s.t).filter((t) => t > from + EDGE && t < to - EDGE)
}
