package Goo

import System
import System.Numerics

internal struct SoftwareBox {
  internal var X float32
  internal var Y float32
  internal var Width float32
  internal var Height float32
  internal var ScaleX float32
  internal var ScaleY float32
  internal var Radii Vector4
  internal var LinearMask bool

  internal prop Empty bool { get -> Width <= 0.0F || Height <= 0.0F || ScaleX == 0.0F || ScaleY == 0.0F }
  internal prop Left float32 { get -> MathF.Min(X, X + Width * ScaleX) }
  internal prop Right float32 { get -> MathF.Max(X, X + Width * ScaleX) }
  internal prop Top float32 { get -> MathF.Min(Y, Y + Height * ScaleY) }
  internal prop Bottom float32 { get -> MathF.Max(Y, Y + Height * ScaleY) }

  internal func ClampBounds(ref left float32, ref top float32, ref right float32, ref bottom float32) {
    if !LinearMask {
      left = MathF.Max(left, Left - 0.5F)
      top = MathF.Max(top, Top - 0.5F)
      right = MathF.Min(right, Right + 0.5F)
      bottom = MathF.Min(bottom, Bottom + 0.5F)
      return
    }
    let fadeLeft = ScaleX > 0.0F ? Radii.W : Radii.Y
    let fadeRight = ScaleX > 0.0F ? Radii.Y : Radii.W
    let fadeTop = ScaleY > 0.0F ? Radii.X : Radii.Z
    let fadeBottom = ScaleY > 0.0F ? Radii.Z : Radii.X
    if fadeLeft > 0.0F { left = MathF.Max(left, Left - 2.0F) }
    if fadeTop > 0.0F { top = MathF.Max(top, Top - 2.0F) }
    if fadeRight > 0.0F { right = MathF.Min(right, Right + 2.0F) }
    if fadeBottom > 0.0F { bottom = MathF.Min(bottom, Bottom + 2.0F) }
  }

  internal func Inset(left float32, top float32, right float32, bottom float32, radii Vector4) SoftwareBox {
    var box = this
    box.X += left * ScaleX
    box.Y += top * ScaleY
    box.Width -= left + right
    box.Height -= top + bottom
    box.Radii = Normalize(box.Width, box.Height, radii)
    return box
  }

  internal func Interior(screenY float32, out start int32, out end int32) {
    let y = (screenY - Y) / ScaleY
    if LinearMask {
      if (Radii.X > 0.0F && y < Radii.X) || (Radii.Z > 0.0F && Height - y < Radii.Z) {
        start = 0
        end = 0
        return
      }
      let fadeLeft = ScaleX > 0.0F ? Radii.W : Radii.Y
      let fadeRight = ScaleX > 0.0F ? Radii.Y : Radii.W
      let sx = MathF.Abs(ScaleX)
      start = fadeLeft > 0.0F ? int32(MathF.Ceiling(Left + fadeLeft * sx - 0.5F)) : Int32.MinValue
      end = fadeRight > 0.0F ? int32(MathF.Floor(Right - fadeRight * sx - 0.5F)) + 1 : Int32.MaxValue
      return
    }
    let ey = MathF.Max(0.5F / MathF.Abs(ScaleY), 0.0001F)
    let last = Height - ey
    if y < ey || y > last {
      start = 0
      end = 0
      return
    }
    let top = y - ey
    let bottom = last - y
    let scale = MathF.Abs(ScaleX)
    let pad = MathF.Max(0.5F, scale * 0.0001F)
    let left = pad + scale * MathF.Max(RoundInset(top, Radii.X), RoundInset(bottom, Radii.W))
    let right = pad + scale * MathF.Max(RoundInset(top, Radii.Y), RoundInset(bottom, Radii.Z))
    start = int32(MathF.Ceiling(Left + (ScaleX > 0.0F ? left : right) - 0.5F))
    end = int32(MathF.Floor(Right - (ScaleX > 0.0F ? right : left) - 0.5F)) + 1
  }

  /// Reports whether these pixels all have full coverage. The box is convex, so the first and last row decide.
  internal func Contains(x0 int32, y0 int32, x1 int32, y1 int32) bool {
    Interior(float32(y0) + 0.5F, out var start, out var end)
    if x0 < start || x1 > end { return false }
    Interior(float32(y1) - 0.5F, out start, out end)
    return x0 >= start && x1 <= end
  }

  internal func Coverage(screenX float32, screenY float32) float32 {
    let x = (screenX - X) / ScaleX
    let y = (screenY - Y) / ScaleY
    if LinearMask {
      var cov = 1.0F
      if Radii.W > 0.0F { cov *= Saturate(x / Radii.W) }
      if Radii.X > 0.0F { cov *= Saturate(y / Radii.X) }
      if Radii.Y > 0.0F { cov *= Saturate((Width - x) / Radii.Y) }
      if Radii.Z > 0.0F { cov *= Saturate((Height - y) / Radii.Z) }
      return cov
    }
    let ex = MathF.Max(0.5F / MathF.Abs(ScaleX), 0.0001F)
    let ey = MathF.Max(0.5F / MathF.Abs(ScaleY), 0.0001F)
    let overlapX = MathF.Min(Saturate(0.5F + MathF.Min(x, Width - x) / (2.0F * ex)), Width / (2.0F * ex))
    let overlapY = MathF.Min(Saturate(0.5F + MathF.Min(y, Height - y) / (2.0F * ey)), Height / (2.0F * ey))
    if overlapX <= 0.0F || overlapY <= 0.0F { return 0.0F }
    if Radii == Vector4.Zero { return overlapX * overlapY }
    let cut = CornerCut(-x, -y, Radii.X, ex, ey) + CornerCut(x - Width, -y, Radii.Y, ex, ey)
      + CornerCut(x - Width, y - Height, Radii.Z, ex, ey) + CornerCut(-x, y - Height, Radii.W, ex, ey)
    return Saturate(overlapX * overlapY - cut / (4.0F * ex * ey))
  }

  internal func Distance(screenX float32, screenY float32) float32 {
    let x = (screenX - X) / ScaleX - Width * 0.5F
    let y = (screenY - Y) / ScaleY - Height * 0.5F
    let radius = x < 0.0F ? (y < 0.0F ? Radii.X : Radii.W) : (y < 0.0F ? Radii.Y : Radii.Z)
    let qx = MathF.Abs(x) - Width * 0.5F + radius
    let qy = MathF.Abs(y) - Height * 0.5F + radius
    return Vector2(MathF.Max(qx, 0.0F), MathF.Max(qy, 0.0F)).Length() + MathF.Min(MathF.Max(qx, qy), 0.0F) - radius
  }

  shared {
    internal func Normalize(width float32, height float32, source Vector4) Vector4 {
      let r = Vector4.Max(source, Vector4.Zero)
      let x = MathF.Max(r.X + r.Y, r.W + r.Z)
      let y = MathF.Max(r.X + r.W, r.Y + r.Z)
      let sx = x > width && x > 0.0F ? width / x : 1.0F
      let sy = y > height && y > 0.0F ? height / y : 1.0F
      return r * MathF.Min(sx, sy)
    }

    private func RoundInset(depth float32, radius float32) float32 ->
      if depth >= radius { 0.0F } else { radius - MathF.Sqrt(depth * (2.0F * radius - depth)) }

    private func Saturate(value float32) float32 -> Math.Clamp(value, 0.0F, 1.0F)

    private func CornerCut(x float32, y float32, r float32, ex float32, ey float32) float32 ->
      x + r + ex <= 0.0F || y + r + ey <= 0.0F ? 0.0F : CornerArea(x, y, r, ex, ey)

    private func CornerArea(x float32, y float32, r float32, ex float32, ey float32) float32 {
      let x0 = Math.Clamp(x + r - ex, 0.0F, r)
      let x1 = Math.Clamp(x + r + ex, 0.0F, r)
      let y0 = Math.Clamp(y + r - ey, 0.0F, r)
      let y1 = Math.Clamp(y + r + ey, 0.0F, r)
      if x1 <= x0 || y1 <= y0 || x1 * x1 + y1 * y1 <= r * r { return 0.0F }
      if x0 * x0 + y0 * y0 >= r * r { return (x1 - x0) * (y1 - y0) }
      let first = Math.Clamp(MathF.Sqrt((r - y1) * (r + y1)), x0, x1)
      let second = Math.Clamp(MathF.Sqrt((r - y0) * (r + y0)), x0, x1)
      let firstHeight = MathF.Sqrt((r - first) * (r + first))
      let secondHeight = MathF.Sqrt((r - second) * (r + second))
      let angle = 2.0F * MathF.Asin(MathF.Min(Vector2(second - first, firstHeight - secondHeight).Length() / MathF.Max(2.0F * r, 0.000001F), 1.0F))
      let square = angle * angle
      let segment = r * r * angle * square / 12.0F * (1.0F - square / 20.0F + square * square / 840.0F)
      let inside = (y1 - y0) * (first - x0) + (second - first) * ((firstHeight + secondHeight) * 0.5F - y0) + segment
      return (x1 - x0) * (y1 - y0) - inside
    }
  }
}
