// What sits behind the video, over the stage's own colour: the blurred image, then the texture (sharp, on top
// of the blur). The strength is the layer's opacity, so dragging the slider redraws nothing.
import { useLayoutEffect, useRef } from 'react'
import { imageLayer, type LookSettings } from './look'
import { paintTexture } from './texture'

export function Backdrop({ look, aspect }: { look: LookSettings; aspect: number }) {
  const blurred = imageLayer(look)
  return (
    <>
      {blurred && <div className="bg-image" style={blurred} />}
      {!!look.texture && <Texture aspect={aspect} amount={look.texture} />}
    </>
  )
}

function Texture({ aspect, amount }: { aspect: number; amount: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (ref.current) paintTexture(ref.current, aspect)
  }, [aspect])
  return <canvas ref={ref} className="bg-texture" aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'overlay', opacity: amount / 100 }} />
}
