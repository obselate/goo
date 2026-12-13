package GooGallery

import Goo
import System
import System.Numerics

class GalleryShaderPrograms {
    private let lab[3]Shader
    /// Gets the radial light shader used by the hero header.
    public let Hero Shader

    public init() {
        lab[0] = Shader("Shaders/wolfenstein.slang")
        lab[1] = Shader("Shaders/radial_light.slang")
        lab[2] = Shader("Shaders/dither.slang")

        Hero = Shader("Shaders/radial_light.slang")
        lab[2].SetParameter(2, Vector4(0.0F, 0.5F, 1.0F, 0.0F))
    }

    /// Gets the Shader Lab shader instance for the specified program index.
    public func Lab(index int32) Shader -> lab[index]
}
