package GooGallery

import Goo
import System

class GalleryGooSpringSimulation : Simulation {
    private let target float64
    private let displacement float64
    private let decay float64
    private let frequency float64
    private let sineWeight float64

    public init(start float64, target float64, velocity float64) {
        this.target = target
        displacement = start - target
        decay = 6.5
        frequency = 11.0
        sineWeight = (velocity + decay * displacement) / frequency
    }

    /// Gets the spring coordinate at the specified elapsed time.
    public override func Position(elapsed TimeSpan) float64 {
        if Done(elapsed) {
            return target
        }
        let t = elapsed.TotalSeconds
        let envelope = Math.Exp(-decay * t)
        return target +
            envelope * (
            displacement * Math.Cos(frequency * t)
            + sineWeight * Math.Sin(frequency * t)
        )
    }

    /// Gets the spring velocity at the specified elapsed time.
    public override func Velocity(elapsed TimeSpan) float64 {
        if Done(elapsed) {
            return 0.0
        }
        let t = elapsed.TotalSeconds
        let phase = frequency * t
        let cosineWeight = -decay * displacement + frequency * sineWeight
        let nextSineWeight = -frequency * displacement - decay * sineWeight
        return Math.Exp(-decay * t) * (cosineWeight * Math.Cos(phase) + nextSineWeight * Math.Sin(phase))
    }

    /// Gets whether the spring has settled.
    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= 1.15
}

func GalleryGooSpringSpec(start float64, target float64, velocity float64) Simulation ->
GalleryGooSpringSimulation(start, target, velocity)

class GalleryGooFollowSimulation : Simulation {
    private let target float64
    private let displacement float64
    private let decay float64

    public init(start float64, target float64, velocity float64) {
        this.target = target
        displacement = start - target
        decay = 20.0
    }

    /// Gets the damped pointer-follow coordinate.
    public override func Position(elapsed TimeSpan) float64 {
        if Done(elapsed) {
            return target
        }
        return target + displacement * Math.Exp(-decay * elapsed.TotalSeconds)
    }

    /// Gets the damped pointer-follow velocity.
    public override func Velocity(elapsed TimeSpan) float64 {
        if Done(elapsed) {
            return 0.0
        }
        return -decay * displacement * Math.Exp(-decay * elapsed.TotalSeconds)
    }

    /// Gets whether the pointer-follow motion has settled.
    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= 0.32
}

func GalleryGooFollowSpec(start float64, target float64, velocity float64) Simulation ->
GalleryGooFollowSimulation(start, target, velocity)
