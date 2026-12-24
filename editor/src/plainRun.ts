// A stretch of plain frames, `from` up to but not including `to`: recording `media` from second `t`, at `rate` times its speed.
export interface PlainRun {
  from: number
  to: number
  media: string
  t: number
  rate: number
}
