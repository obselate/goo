package Goo

import System
import System.Numerics

/// Port of HarfBuzz hb-gpu-fragment.glsl and hb-gpu-vertex.glsl.
/// Copyright (C) 2026 Behdad Esfahbod
/// Copyright (C) 2017 Eric Lengyel
/// The Slug coverage algorithm is by Eric Lengyel: https://github.com/EricLengyel/Slug
/// Permission is hereby granted, without written agreement and without license or royalty fees,
/// to use, copy, modify, and distribute this software and its documentation for any purpose,
/// provided that the above copyright notice and the following two paragraphs appear in all copies of this software.
/// IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR DIRECT, INDIRECT, SPECIAL,
/// INCIDENTAL, OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
/// DOCUMENTATION, EVEN IF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
/// THE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
/// THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THE SOFTWARE
/// PROVIDED HEREUNDER IS ON AN "AS IS" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO
/// PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
internal partial struct SoftwareGlyphCoverage {
  private const MsaaCutoffPpem float32 = 16.0F
  private const MsaaFullPpem float32 = 8.0F
  private let glyph int32
  private let extent Vector4
  private let horizontalBands int32
  private let verticalBands int32
  private let upem float32
  private let bandScale Vector2
  private let bandOffset Vector2

  internal init(atlas ReadOnlySpan[int16], glyphLocation int32) {
    glyph = glyphLocation
    let header = glyph * 4
    extent = Vector4(float32(atlas[header]), float32(atlas[header + 1]), float32(atlas[header + 2]), float32(atlas[header + 3])) * 0.25F
    horizontalBands = int32(atlas[header + 4])
    verticalBands = int32(atlas[header + 5])
    upem = MathF.Min(float32(atlas[header + 6]), float32(atlas[header + 7]))
    bandScale = Vector2(float32(verticalBands), float32(horizontalBands)) /
      Vector2.Max(Vector2(extent.Z - extent.X, extent.W - extent.Y), Vector2(1.0F / 65536.0F))
    bandOffset = -Vector2(extent.X, extent.Y) * bandScale
  }

  internal func Mask(atlas ReadOnlySpan[int16], bounds Vector4, scale Vector2, phase Vector2) SoftwareGlyphMask {
    let result = CreateMask(bounds, scale, phase)
    if horizontalBands <= 0 || verticalBands <= 0 { return result }
    let left = result.Left
    let top = result.Top
    let width = result.Width
    let height = result.Height
    let mask = result.Pixels
    let step = Vector2.One / scale
    let emsPerPixel = Vector2.Abs(step)
    let sample = step * 0.25F
    let pixelsPerUnit = Vector2.One / emsPerPixel
    let pad = Vector2.Abs(sample) + Vector2(0.5F) / Vector2.Max(pixelsPerUnit, Vector2(0.0001F))
    let ppem = upem / MathF.Max(MathF.Max(emsPerPixel.X, emsPerPixel.Y), 0.000001F)
    let useSingle = ppem >= MsaaCutoffPpem
    let fullMsaa = ppem <= MsaaFullPpem
    let blend = if !useSingle && !fullMsaa { Smoothstep(MsaaCutoffPpem, MsaaFullPpem, ppem) } else { 0.0F }
    let subpixelScale = pixelsPerUnit * 2.0F
    for y in 0 ... height {
      let ty = (float32(top + y) + 0.5F - phase.Y) * step.Y
      if ty + pad.Y < extent.Y || ty - pad.Y > extent.W { continue }
      for x in 0 ... width {
        let tx = (float32(left + x) + 0.5F - phase.X) * step.X
        if tx + pad.X < extent.X || tx - pad.X > extent.Z { continue }
        let coverage = if useSingle {
          Sample(atlas, tx, ty, pixelsPerUnit)
        } else {
          let msaa = (Sample(atlas, tx - sample.X, ty - sample.Y, subpixelScale)
            + Sample(atlas, tx + sample.X, ty - sample.Y, subpixelScale)
            + Sample(atlas, tx + sample.X, ty + sample.Y, subpixelScale)
            + Sample(atlas, tx - sample.X, ty + sample.Y, subpixelScale)) * 0.25F
          if fullMsaa { msaa } else {
            let single = Sample(atlas, tx, ty, pixelsPerUnit)
            single + (msaa - single) * blend
          }
        }
        mask[y * width + x] = uint8(MathF.Round(coverage * 255.0F))
      }
    }
    return result
  }

  private func Sample(atlas ReadOnlySpan[int16], x float32, y float32, scale Vector2) float32 {
    let h = Math.Clamp(int32(y * bandScale.Y + bandOffset.Y), 0, horizontalBands - 1)
    let v = Math.Clamp(int32(x * bandScale.X + bandOffset.X), 0, verticalBands - 1)
    let horizontal = Ray(atlas, (glyph + 2 + h) * 4, x, y, scale.X, false)
    let vertical = Ray(atlas, (glyph + 2 + horizontalBands + v) * 4, y, x, scale.Y, true)
    return Saturate(MathF.Max(MathF.Abs(horizontal.X * horizontal.Y + vertical.X * vertical.Y)
      / MathF.Max(horizontal.Y + vertical.Y, 1.0F / 65536.0F), MathF.Min(MathF.Abs(horizontal.X), MathF.Abs(vertical.X))))
  }

  private func Ray(atlas ReadOnlySpan[int16], band int32, along float32, across float32, pixelsPerUnit float32, vertical bool) Vector2 {
    let lowRay = along < float32(atlas[band + 3]) * 0.25F
    let first = (glyph + int32(atlas[band + (lowRay ? 2 : 1)]) + 32768) * 4
    let offset = vertical ? 1 : 0
    let perpendicular = 1 - offset
    var coverage = 0.0F
    var weight = 0.0F
    for index in 0 ... int32(atlas[band]) {
      let curve = (glyph + int32(atlas[first + index * 4]) + 32768) * 4
      let q1 = float32(atlas[curve + offset]) * 0.25F
      let q2 = float32(atlas[curve + offset + 2]) * 0.25F
      let q3 = float32(atlas[curve + offset + 4]) * 0.25F
      let p1 = q1 - along
      let p2 = q2 - along
      let p3 = q3 - along
      if (lowRay ? MathF.Min(MathF.Min(p1, p2), p3) : -MathF.Max(MathF.Max(p1, p2), p3)) * pixelsPerUnit > 0.5F { break }
      let n1 = float32(atlas[curve + perpendicular]) * 0.25F
      let n2 = float32(atlas[curve + perpendicular + 2]) * 0.25F
      let n3 = float32(atlas[curve + perpendicular + 4]) * 0.25F
      let distance = n1 - across
      let signs = (BitConverter.SingleToUInt32Bits(distance) >> 31)
        | ((BitConverter.SingleToUInt32Bits(n2 - across) >> 30) & 2u)
        | ((BitConverter.SingleToUInt32Bits(n3 - across) >> 29) & 4u)
      let code = (0x2e74u >> int32(signs)) & 0x101u
      if code == 0u { continue }
      let a = n1 - n2 * 2.0F + n3
      let b = n1 - n2
      let d = MathF.Sqrt(MathF.Max(b * b - a * distance, 0.0F))
      let inverse = 1.0F / a
      let linear = distance * (0.5F / b)
      let aAlong = q1 - q2 * 2.0F + q3
      let bAlong = (q1 - q2) * 2.0F
      let direction = lowRay ? -1.0F : 1.0F
      if (code & 1u) != 0u {
        let t = a == 0.0F ? linear : (b - d) * inverse
        let r = ((aAlong * t - bAlong) * t + p1) * pixelsPerUnit
        coverage += Saturate(0.5F + r * direction)
        weight = MathF.Max(weight, Saturate(1.0F - MathF.Abs(r) * 2.0F))
      }
      if code > 1u {
        let t = a == 0.0F ? linear : (b + d) * inverse
        let r = ((aAlong * t - bAlong) * t + p1) * pixelsPerUnit
        coverage -= Saturate(0.5F + r * direction)
        weight = MathF.Max(weight, Saturate(1.0F - MathF.Abs(r) * 2.0F))
      }
    }
    return Vector2(lowRay != vertical ? -coverage : coverage, weight)
  }

  shared {
    private func Saturate(value float32) float32 -> Math.Clamp(value, 0.0F, 1.0F)

    private func Smoothstep(edge0 float32, edge1 float32, x float32) float32 {
      let t = Saturate((x - edge0) / (edge1 - edge0))
      return t * t * (3.0F - 2.0F * t)
    }
  }
}

internal struct SoftwareGlyphMask {
  internal var Left int32
  internal var Top int32
  internal var Width int32
  internal var Height int32
  internal var Pixels []uint8 = Array.Empty[uint8]()
  internal var Colors([]uint32)?
}
