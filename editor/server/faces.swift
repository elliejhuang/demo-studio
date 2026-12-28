// Finds faces in stretches of a video, for the editor's "a face isn't covered" message (faces.ts).
//   faces <video> <a-b,a-b,...> <looks per second>
// One JSON line per face: {"t","x","y","w","h","c"}, the box in fractions of the picture from the top left.
import AVFoundation
import Vision

let args = CommandLine.arguments
guard args.count == 4, let fps = Double(args[3]), fps > 0 else { exit(2) }
let gen = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: args[1])))
gen.appliesPreferredTrackTransform = true // phone video is stored sideways
gen.maximumSize = CGSize(width: 960, height: 960)
let near = CMTime(seconds: 0.5 / fps, preferredTimescale: 600)
gen.requestedTimeToleranceBefore = near
gen.requestedTimeToleranceAfter = near
for span in args[2].split(separator: ",") {
  let p = span.split(separator: "-").compactMap { Double($0) }
  guard p.count == 2, p[1] > p[0] else { continue }
  let n = max(1, Int(((p[1] - p[0]) * fps).rounded(.up)))
  for k in 0..<n {
    autoreleasepool {
      let t = p[0] + (p[1] - p[0]) * (Double(k) + 0.5) / Double(n)
      guard let cg = try? gen.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
      let find = VNDetectFaceRectanglesRequest()
      try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([find])
      for f in find.results ?? [] {
        let b = f.boundingBox
        print(String(format: "{\"t\":%.3f,\"x\":%.4f,\"y\":%.4f,\"w\":%.4f,\"h\":%.4f,\"c\":%.2f}", t, b.minX, 1 - b.maxY, b.width, b.height, f.confidence))
      }
    }
  }
}
