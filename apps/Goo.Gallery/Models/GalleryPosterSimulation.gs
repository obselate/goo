package GooGallery

import Goo
import System

class GalleryPosterReflowSimulation : Simulation {
    private let from float64
    private let to float64
    private let duration float64

    init(start float64, target float64, velocity float64) {
        from = start
        to = target
        duration = 0.22
    }

    /// Gets the eased reflow coordinate.
    public override func Position(elapsed TimeSpan) float64 {
        let t = elapsed.TotalSeconds
        if t <= 0.0 {
            return from
        }
        if t >= duration {
            return to
        }
        let remaining = 1.0 - t / duration
        let eased = 1.0 - remaining * remaining * remaining
        return from + (to - from) * eased
    }

    /// Gets the eased reflow velocity.
    public override func Velocity(elapsed TimeSpan) float64 {
        let t = elapsed.TotalSeconds
        if t <= 0.0 || t >= duration {
            return 0.0
        }
        let remaining = 1.0 - t / duration
        return (to - from) * 3.0 * remaining * remaining / duration
    }

    /// Gets whether the reflow has settled.
    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= duration
}

func GalleryPosterReflowSpec(start float64, target float64, velocity float64) Simulation ->
GalleryPosterReflowSimulation(start, target, velocity)
