package GooGallery

import Goo
import System
import System.IO
import System.Numerics

class GalleryShaderPrograms {
    private let lab[3]ShaderEffect
    /// Gets the radial light shader effect used by the hero header.
    public let Hero ShaderEffect

    public init() {
        let wolfenstein = ShaderEffectProgram.Load(
            Path.Combine(AppContext.BaseDirectory, "Shaders", "wolfenstein.goo-effect")
        )
        let radial = ShaderEffectProgram.Load(
            Path.Combine(AppContext.BaseDirectory, "Shaders", "radial_light.goo-effect")
        )
        let dither = ShaderEffectProgram.Load(Path.Combine(AppContext.BaseDirectory, "Shaders", "dither.goo-effect"))

        lab[0] = ShaderEffect(wolfenstein, samplesBackdrop: false)
        lab[1] = ShaderEffect(radial, samplesBackdrop: false)
        lab[2] = ShaderEffect(dither, samplesBackdrop: false)

        Hero = ShaderEffect(radial, samplesBackdrop: false)
        lab[2].SetParameter(2, Vector4(0.0F, 0.5F, 1.0F, 0.0F))
    }

    /// Gets the Shader Lab effect instance for the specified program index.
    public func Lab(index int32) ShaderEffect -> lab[index]
}
