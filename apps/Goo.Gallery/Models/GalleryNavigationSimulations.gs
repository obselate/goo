package GooGallery

import Goo
import System

class GalleryGooSpringSimulation : GallerySpringSimulation {
    public init(start float64, target float64, velocity float64)
        : base(start, target, velocity, 6.5, 11.0, 1.15) {}
}

func GalleryGooSpringSpec(start float64, target float64, velocity float64) Simulation ->
    GalleryGooSpringSimulation(start, target, velocity)

class GalleryGooFollowSimulation : Simulation {
    private let target float64
    private let displacement float64

    public init(start float64, target float64, velocity float64) {
        this.target = target
        displacement = start - target
    }

    /// Gets the damped pointer-follow coordinate.
    public override func Position(elapsed TimeSpan) float64 ->
        Done(elapsed) ? target : target + displacement * Math.Exp(-20.0 * elapsed.TotalSeconds)

    /// Gets the damped pointer-follow velocity.
    public override func Velocity(elapsed TimeSpan) float64 ->
        Done(elapsed) ? 0.0 : -20.0 * displacement * Math.Exp(-20.0 * elapsed.TotalSeconds)

    /// Gets whether the pointer-follow motion has settled.
    public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= 0.32
}

func GalleryGooFollowSpec(start float64, target float64, velocity float64) Simulation ->
    GalleryGooFollowSimulation(start, target, velocity)
