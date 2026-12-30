// The Canvas shape choice: whatever the recording is, a YouTube video, a Short, a square or a portrait post.
import { RATIOS, type FrameRatio } from './look'
import { Seg } from './StyleBits'

export const RatioPick = ({ value, onPick }: { value: FrameRatio; onPick: (id: FrameRatio) => void }) => <Seg label="Shape" value={value} options={RATIOS} onPick={onPick} />
