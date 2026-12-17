package GooGallery

import Goo
import System

class GalleryPosterReflowSimulation : Simulation {
    private let from float64
    private let to float64

    init(start float64, target float64, velocity float64) {
        from = start
        to = target
    }

    /// Gets the eased reflow coordinate.
    public override func Position(elapsed TimeSpan) float64 {
        let t = elapsed.TotalSeconds
        if t <= 0.0 {
            return from
        }
        if t >= 0.22 {
            return to
        }
        let rem = 1.0 - t / 0.22
        return from + (to - from) * (1.0 - rem * rem * rem)
    }

    /// Gets the eased reflow velocity.
    public override func Velocity(elapsed TimeSpan) float64 {
        let t = elapsed.TotalSeconds
        if t <= 0.0 || t >= 0.22 {
            return 0.0
        }
        let rem = 1.0 - t / 0.22
        return (to - from) * 3.0 * rem * rem / 0.22
    }

    /// Gets whether the reflow has settled.
    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= 0.22
}

func GalleryPosterReflowSpec(s float64, t float64, v float64) Simulation ->
GalleryPosterReflowSimulation(s, t, v)
