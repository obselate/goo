package GooGallery

import Goo
import System

class GalleryPosterReflowItem {
    private let handle ElementHandle = ElementHandle{}
    private let offset Anim[Point]
    private var layout Point
    private var initialized bool

    internal init(animatedOffset Anim[Point]) {
        offset = animatedOffset
        handle.MetricsChanged += trackMetrics
    }

    internal prop Handle ElementHandle {
        get -> handle
    }
    internal prop Offset Point {
        get -> offset.Value
    }

    internal func Dispose() {
        handle.MetricsChanged -= trackMetrics
    }

    private func trackMetrics(metrics ElementMetrics) {
        if !metrics.IsMounted {
            initialized = false
            return
        }
        let cur = offset.Value
        let next = Point{X: metrics.BorderBox.X - cur.X, Y: metrics.BorderBox.Y - cur.Y}
        if !initialized {
            layout = next
            initialized = true
            return
        }
        let dx = layout.X - next.X
        let dy = layout.Y - next.Y
        layout = next
        if Math.Abs(dx) < 0.01 && Math.Abs(dy) < 0.01 {
            return
        }
        offset.Play(Point{X: cur.X + dx, Y: cur.Y + dy}, Point{}, GalleryPosterReflowSpec)
    }
}
