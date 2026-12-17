package Goo

import System
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.Intrinsics

private sealed partial class SoftwareRasterBand {
  shared {
    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func GradientChannel(begin float32, delta float32, amount Vector128[float32], alpha Vector128[float32],
      bias Vector128[float32]) Vector128[uint32] {
      let color = Vector128.Create(begin) + amount * Vector128.Create(delta)
      let clamped = ClampZeroTo(color, alpha) + bias
      return RoundByteVector(ClampZeroTo(clamped, alpha))
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func DitherFloor(value Vector128[float32]) Vector128[float32] {
      let truncated = Vector128.ConvertToSingle(Vector128.ConvertToInt32Native(value))
      return truncated - (Vector128.LessThan(value, truncated) & Vector128.Create(1.0F))
    }
  }

  private func Gradient(pixels Span[uint32], bounds ConservativeBounds, transformIndex int32, radii Vector4,
    origin Vector2, direction Vector2, first int32, count int32, opacity float32, radial bool) bool {
    let transform = ResolveTransform(transformIndex, out var scroll)
    var opaque = true
    for index in first ... (first + count) {
      let color = ColorComponents(frame.GradientStops[index].Color, opacity)
      stopColors[index] = color
      opaque = opaque && color.W >= 1.0F
    }
    let phase = (scroll + layerDither) * 16.0F
    let paint = SoftwarePaint{ Expand: radii != Vector4.Zero,
      GradientStart: first, GradientCount: count, GradientOpaque: opaque, Radial: radial, Origin: origin,
      Direction: if radial { direction } else { direction / MathF.Max(direction.LengthSquared(), 0.0001F) },
      Dither: Vector2(float32(Math.Clamp(int32(MathF.Round(phase.X)), -134217728, 134217727)),
        float32(Math.Clamp(int32(MathF.Round(phase.Y)), -2097152, 2097151))) / 16.0F }
    if !AxisAligned(transform) { PaintTransformed(pixels, bounds, transform, radii, in paint) }
    else { Paint(pixels, Shape(bounds, transform, radii), paint) }
    return true
  }

  private func GradientColor(in paint SoftwarePaint, uv Vector2, screenX float32, ditherY float32,
    ref next int32) Vector4 {
    let vector = uv - paint.Origin
    let amount = Math.Clamp(paint.Radial ? (vector / paint.Direction).Length() : Vector2.Dot(vector, paint.Direction), 0.0F, 1.0F)
    let first = paint.GradientStart
    let last = first + paint.GradientCount
    let stops = frame.GradientStops
    while next < last && stops[next].Offset <= amount { next++ }
    while next > first && stops[next - 1].Offset > amount { next-- }
    var color = stopColors[Math.Max(next - 1, first)]
    if next > first && next < last {
      let a = stops[next - 1].Offset
      let b = stops[next].Offset
      color = Vector4.Lerp(color, stopColors[next], (amount - a) / (b - a))
    }
    if color.W <= 0.0F { return color }
    let x = MathF.Floor(screenX + paint.Dither.X)
    let noise = Fraction(52.9829189F * Fraction(x * 0.06711056F + ditherY))
    let maximum = Vector4(color.W)
    let bias = Vector4((noise - 0.5F) * (color.W / 255.0F))
    let dithered = Vector4.Clamp(Vector4.Clamp(color, Vector4.Zero, maximum) + bias, Vector4.Zero, maximum)
    return Vector4(dithered.X, dithered.Y, dithered.Z, color.W)
  }

  private func GradientSpan(row Span[uint32], start int32, end int32, y float32, box SoftwareBox,
    in paint SoftwarePaint) {
    let first = paint.GradientStart
    let last = first + paint.GradientCount
    let stops = frame.GradientStops
    var next = first
    var lower = Vector128.Create(float32.PositiveInfinity)
    var upper = Vector128.Create(float32.NegativeInfinity)
    var begin Vector4
    var delta Vector4
    var interval Vector128[float32]
    var interpolate bool
    var intervalOpaque bool
    let v = (y - box.Y) / box.ScaleY / box.Height
    let w = box.ScaleX * box.Width
    let vy = v - paint.Origin.Y
    let yTerm = if paint.Radial { (vy / paint.Direction.Y) * (vy / paint.Direction.Y) } else { vy * paint.Direction.Y }
    let ditherY = MathF.Floor(y + paint.Dither.Y) * 0.00583715F
    let originX = Vector128.Create(paint.Origin.X)
    let boxX = Vector128.Create(box.X)
    let boxWidth = Vector128.Create(w)
    let directionX = Vector128.Create(paint.Direction.X)
    let directionY = Vector128.Create(yTerm)
    let ditherX = Vector128.Create(paint.Dither.X)
    let exactDitherGrid = end <= 262144 && MathF.Abs(paint.Dither.X) <= 262144.0F
    let ditherGridOffset = Vector128.Create(MathF.Floor(paint.Dither.X + 0.5F) - 0.5F)
    let ditherRow = Vector128.Create(ditherY)
    let radial = paint.Radial
    let alwaysOpaque = paint.GradientOpaque
    // Keep groups anchored to screen coordinates when a damage rectangle cuts a span.
    var x = start & ~3
    while x < end {
      let sx = Vector128.ConvertToSingle(Vector128.Create(x) + Vector128.Create(0, 1, 2, 3)) + Vector128.Create(0.5F)
      let u = ((sx - boxX) / boxWidth) - originX
      let dx = radial ? u / directionX : u * directionX
      let amount = Vector128.Clamp(radial ? Vector128.Sqrt(dx * dx + directionY) : dx + directionY,
        Vector128[float32].Zero, Vector128.Create(1.0F))
      var crossesStop = Vector128.GreaterThanOrEqualAny(amount, upper)
      if crossesStop || !Vector128.GreaterThanOrEqualAll(amount, lower) {
        let minimum = MathF.Min(MathF.Min(amount.GetElement(0), amount.GetElement(1)),
          MathF.Min(amount.GetElement(2), amount.GetElement(3)))
        while next < last && stops[next].Offset <= minimum { next++ }
        while next > first && stops[next - 1].Offset > minimum { next-- }
        begin = stopColors[Math.Max(next - 1, first)]
        let low = next > first ? stops[next - 1].Offset : float32.NegativeInfinity
        let high = next < last ? stops[next].Offset : float32.PositiveInfinity
        lower = Vector128.Create(low)
        upper = Vector128.Create(high)
        interpolate = next > first && next < last
        if interpolate {
          interval = Vector128.Create(high - low)
          delta = stopColors[next] - begin
        } else { delta = Vector4.Zero }
        intervalOpaque = alwaysOpaque || (begin.W == 1.0F && delta.W == 0.0F)
        crossesStop = Vector128.GreaterThanOrEqualAny(amount, upper)
      }

      var source Vector128[uint32]
      var opaque = alwaysOpaque
      if crossesStop {
        let x0 = float32(x) + 0.5F
        var scalarNext = next
        source = Vector128.Create(
          Encode(GradientColor(in paint, Vector2((x0 - box.X) / w, v), x0, ditherY, ref scalarNext)),
          Encode(GradientColor(in paint, Vector2((x0 + 1.0F - box.X) / w, v), x0 + 1.0F, ditherY, ref scalarNext)),
          Encode(GradientColor(in paint, Vector2((x0 + 2.0F - box.X) / w, v), x0 + 2.0F, ditherY, ref scalarNext)),
          Encode(GradientColor(in paint, Vector2((x0 + 3.0F - box.X) / w, v), x0 + 3.0F, ditherY, ref scalarNext)))
      } else {
        opaque = intervalOpaque
        let fraction = interpolate ? (amount - lower) / interval : Vector128[float32].Zero
        let alpha = if opaque { Vector128.Create(1.0F) }
          else { Vector128.Create(begin.W) + fraction * Vector128.Create(delta.W) }
        let grid = exactDitherGrid ? sx + ditherGridOffset : DitherFloor(sx + ditherX)
        let phase = grid * Vector128.Create(0.06711056F) + ditherRow
        let noise = (phase - DitherFloor(phase)) * Vector128.Create(52.9829189F)
        let noiseFloor = Vector128.ConvertToSingle(Vector128.ConvertToInt32Native(noise))
        let ditherScale = opaque ? Vector128.Create(1.0F / 255.0F) : alpha / Vector128.Create(255.0F)
        let bias = (noise - noiseFloor - Vector128.Create(0.5F)) * ditherScale
        source = GradientChannel(begin.Z, delta.Z, fraction, alpha, bias)
          | (GradientChannel(begin.Y, delta.Y, fraction, alpha, bias) << 8)
          | (GradientChannel(begin.X, delta.X, fraction, alpha, bias) << 16)
          | (if opaque { Vector128.Create(0xff000000u) } else { RoundByteVector(alpha) << 24 })
      }

      if x >= start && x + 4 <= end {
        let offset = x - targetLeft
        let result = if opaque { source } else { BlendPacked(Vector128.LoadUnsafe(in row[offset]), source) }
        Vector128.StoreUnsafe(result, ref row[offset])
      } else {
        var column = Math.Max(x, start)
        let lastColumn = Math.Min(x + 4, end)
        while column < lastColumn {
          let pixel = source.GetElement(column - x)
          let offset = column - targetLeft
          row[offset] = if opaque { pixel } else { BlendPacked(row[offset], pixel) }
          column++
        }
      }
      x += 4
    }
  }
}
