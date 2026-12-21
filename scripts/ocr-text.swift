// Prints the text the Mac's Vision framework reads in an image, one line per piece found.
// Usage: swift scripts/ocr-text.swift <image.png>
// Used by scripts/e2e-map-labels.sh: the map's labels are drawn by Mapbox, outside the screen's accessibility tree.
import Foundation
import Vision

guard CommandLine.arguments.count == 2 else {
  FileHandle.standardError.write("usage: ocr-text.swift <image>\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
do {
  try VNImageRequestHandler(url: url).perform([request])
} catch {
  FileHandle.standardError.write("could not read \(url.path): \(error)\n".data(using: .utf8)!)
  exit(1)
}
for observation in request.results ?? [] {
  if let best = observation.topCandidates(1).first { print(best.string) }
}
