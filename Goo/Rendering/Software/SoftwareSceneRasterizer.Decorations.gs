package Goo

import System
import System.Numerics

private sealed partial class SoftwareRasterBand {
    private func DrawUnderline(pixels Span[uint32], value UnderlineRecord) bool {
        let transform = ResolveTransform(value.TransformIndex, out _)
        if !AxisAligned(transform) {
            return DrawTransformedSolid(pixels, value.Bounds, transform, ColorComponents(value.Color, 1.0F))
        }
        Paint(pixels, Shape(value.Bounds, transform, Vector4.Zero),
            SoftwarePaint{Color: ColorComponents(value.Color, 1.0F)})
        return true
    }
}
