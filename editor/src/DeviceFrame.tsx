import { DEVICE_PAINT, deviceGeometry, devicePlacement, type DeviceFrame } from './device'

// A device frame drawn around a clip: a soft shadow under the body (behind the recording) and
// the body itself (over it, with a hole the shape of the screen, so its rounded corners trim the
// recording). Both sit in the zooming layer, so a zoom moves the device with the picture.
const rr = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}H${x + r}A${r},${r} 0 0 1 ${x},${y + h - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`

const pct = (v: number) => `${v * 100}%`

export function DeviceShadow({ device, areaAspect, aspect }: { device: DeviceFrame; areaAspect: number; aspect: number }) {
  const g = deviceGeometry(device.kind, aspect)
  const b = devicePlacement(areaAspect, g).body
  return (
    <div
      className="device-shadow"
      aria-hidden
      style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h), borderRadius: `${(g.body.r / g.body.w) * 100}% / ${(g.body.r / g.body.h) * 100}%` }}
    />
  )
}

export function DeviceBezel({ device, areaAspect, aspect }: { device: DeviceFrame; areaAspect: number; aspect: number }) {
  const g = deviceGeometry(device.kind, aspect)
  const o = devicePlacement(areaAspect, g).outer
  const c = DEVICE_PAINT[device.color]
  const { body: b, bezel: z, screen: s } = g
  const hole = rr(s.x, s.y, s.w, s.h, s.r)
  return (
    <svg className="device-bezel" aria-hidden viewBox={`0 0 ${g.w} ${g.h}`} preserveAspectRatio="none" style={{ left: pct(o.x), top: pct(o.y), width: pct(o.w), height: pct(o.h) }}>
      {g.buttons.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={Math.min(r.w, r.h) / 2} fill={c.button} />
      ))}
      <path d={rr(b.x, b.y, b.w, b.h, b.r) + hole} fill={c.edge} fillRule="evenodd" />
      <path d={rr(z.x, z.y, z.w, z.h, z.r) + hole} fill={c.bezel} fillRule="evenodd" />
      {/* A hairline where the glass meets the bezel. */}
      <path d={hole} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={0.75} />
      {g.island && <rect x={g.island.x} y={g.island.y} width={g.island.w} height={g.island.h} rx={Math.min(g.island.w, g.island.h) / 2} fill="#000" />}
      {g.camera && <circle cx={g.camera.cx} cy={g.camera.cy} r={g.camera.r} fill={device.color === 'light' ? '#2a2a2e' : '#1c1c20'} />}
    </svg>
  )
}
