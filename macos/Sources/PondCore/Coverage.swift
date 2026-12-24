import CoreGraphics

/// Can any of the wallpaper be seen? macOS reports a wallpaper as visible even when only the strip
/// under the see-through menu bar is left, so the windows above it are checked as well.
public enum Coverage {
    private static let columns = 24, rows = 14
    /// Share of the area (0..1) that no window covers, measured at a grid of points.
    public static func visibleShare(of area: CGRect, under windows: [CGRect]) -> Double {
        guard area.width > 0, area.height > 0 else { return 0 }
        let near = windows.filter { $0.intersects(area) }
        if near.isEmpty { return 1 }
        var free = 0
        for row in 0..<rows {
            for column in 0..<columns {
                let point = CGPoint(x: area.minX + area.width * (CGFloat(column) + 0.5) / CGFloat(columns),
                                    y: area.minY + area.height * (CGFloat(row) + 0.5) / CGFloat(rows))
                if !near.contains(where: { $0.contains(point) }) { free += 1 }
            }
        }
        return Double(free) / Double(columns * rows)
    }
}
