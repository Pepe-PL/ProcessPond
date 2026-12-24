// Draws docs/images/logo.svg as a macOS icon. Used by tools/build-macos.sh:
//   swift macos/icon.swift logo.svg folder.iconset
import AppKit

guard CommandLine.arguments.count == 3, let logo = NSImage(contentsOfFile: CommandLine.arguments[1]) else { exit(1) }
let folder = URL(fileURLWithPath: CommandLine.arguments[2])
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let size = points * scale
        guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4,
                                            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { exit(1) }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
        NSGraphicsContext.current?.imageInterpolation = .high
        let margin = CGFloat(size) * 100 / 1024 // the empty border every Mac icon has
        logo.draw(in: NSRect(x: 0, y: 0, width: size, height: size).insetBy(dx: margin, dy: margin))
        NSGraphicsContext.restoreGraphicsState()
        guard let png = bitmap.representation(using: .png, properties: [:]) else { exit(1) }
        try png.write(to: folder.appendingPathComponent("icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"))
    }
}
