package GooGallery

import Goo
import System

open class GallerySpringSimulation : Simulation {
    private let target float64
    private let displacement float64
    private let decay float64
    private let frequency float64
    private let sineWeight float64
    private let settleTime float64

    public init(
        start float64,
        target float64,
        velocity float64,
        decay float64,
        frequency float64,
        settle float64 = -1.0
    ) {
        this.target = target
        displacement = start - target
        this.decay = decay
        this.frequency = Math.Max(frequency, 0.1)
        sineWeight = (velocity + decay * displacement) / this.frequency
        settleTime = settle > 0.0 ? settle : Math.Max(8.0 / Math.Max(decay, 0.5), 0.5)
    }

    /// Gets the spring coordinate at the specified elapsed time.
    public override func Position(elapsed TimeSpan) float64 {
        if Done(elapsed) {
            return target
        }
        let t = elapsed.TotalSeconds
        let phase = frequency * t
        return target + Math.Exp(-decay * t) * (displacement * Math.Cos(phase) + sineWeight * Math.Sin(phase))
    }

    /// Gets the spring velocity at the specified elapsed time.
    public override func Velocity(elapsed TimeSpan) float64 {
        if Done(elapsed) {
            return 0.0
        }
        let t = elapsed.TotalSeconds
        let phase = frequency * t
        let cosTerm = -decay * displacement + frequency * sineWeight
        let sinTerm = -frequency * displacement - decay * sineWeight
        return Math.Exp(-decay * t) * (cosTerm * Math.Cos(phase) + sinTerm * Math.Sin(phase))
    }

    /// Gets whether the spring simulation has settled.
    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= settleTime
}

func GalleryBouncySpringSpec(s float64, t float64, v float64) Simulation ->
GallerySpringSimulation(s, t, v, 5.0, 13.0)

func GallerySnappySpringSpec(s float64, t float64, v float64) Simulation ->
GallerySpringSimulation(s, t, v, 14.0, 12.0)

func GalleryViscousSpringSpec(s float64, t float64, v float64) Simulation ->
GallerySpringSimulation(s, t, v, 12.0, 4.0)

func GalleryStiffSpringSpec(s float64, t float64, v float64) Simulation ->
GallerySpringSimulation(s, t, v, 12.0, 28.0)
