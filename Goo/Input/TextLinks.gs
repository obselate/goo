package Goo

import System
import System.Buffers

internal class TextLinks {
  shared {
    internal func HitTest(n Node, windowX float32, windowY float32) int32 {
      guard let links = n.TextLinks else { return -1 }
      if links.Length == 0 || n.Retired || n.Disabled { return -1 }
      let point = TransformGeometry.WindowToNode(n, windowX, windowY)
      if !point.Valid { return -1 }
      let localX = float64(point.X - n.Rect.X)
      let localY = float64(point.Y - n.Rect.Y)
      TextGeometryQueries.Prepare(n)
      let rented = ArrayPool[ElementRect].Shared.Rent(32)
      try {
        for i in 0 ... links.Length {
          let linkRange = links[i].Range
          if TextGeometryQueries.CopyRangeRects(n, linkRange, TextCoordinateSpace.Element, rented.AsSpan(), out var required) {
            let rects = required > rented.Length ? [required]ElementRect : rented
            if required > rented.Length {
              TextGeometryQueries.CopyRangeRects(n, linkRange, TextCoordinateSpace.Element, rects.AsSpan(), out required)
            }
            for r in 0 ... required {
              let rect = rects[r]
              if localX >= rect.X && localX <= rect.X + rect.Width
                && localY >= rect.Y && localY <= rect.Y + rect.Height {
                return i
              }
            }
          }
        }
        return -1
      } finally {
        ArrayPool[ElementRect].Shared.Return(rented)
      }
    }

    internal func Activate(n Node, index int32) bool {
      guard let links = n.TextLinks else { return false }
      if index < 0 || index >= links.Length || n.Retired || n.Disabled { return false }
      let link = links[index]
      if link.OnClick == nil && link.OnClickAsync == nil { return false }
      let fallback = CellOwnership.ForCallback(n)
      if let handler = link.OnClick { CallbackDispatch.Invoke(handler, fallback) }
      if let asyncHandler = link.OnClickAsync { CallbackDispatch.InvokeAsync(asyncHandler, fallback) }
      return true
    }

    internal func Bounds(n Node, linkRange TextRange, offsetX float64, offsetY float64) ElementRect {
      TextGeometryQueries.Prepare(n)
      let rented = ArrayPool[ElementRect].Shared.Rent(32)
      try {
        if !TextGeometryQueries.CopyRangeRects(n, linkRange, TextCoordinateSpace.Element, rented.AsSpan(), out var required) || required <= 0 {
          return ElementRect{ X: float64(n.Rect.X) - offsetX, Y: float64(n.Rect.Y) - offsetY, Width: 0.0, Height: 0.0 }
        }
        let rects = required > rented.Length ? [required]ElementRect : rented
        if required > rented.Length {
          TextGeometryQueries.CopyRangeRects(n, linkRange, TextCoordinateSpace.Element, rects.AsSpan(), out required)
        }
        var minX = Double.PositiveInfinity
        var minY = Double.PositiveInfinity
        var maxX = Double.NegativeInfinity
        var maxY = Double.NegativeInfinity
        for i in 0 ... required {
          let r = rects[i]
          if r.X < minX { minX = r.X }
          if r.Y < minY { minY = r.Y }
          if r.X + r.Width > maxX { maxX = r.X + r.Width }
          if r.Y + r.Height > maxY { maxY = r.Y + r.Height }
        }
        if !Double.IsFinite(minX) { return ElementRect{} }
        return ElementRect{
          X: float64(n.Rect.X) + minX - offsetX,
          Y: float64(n.Rect.Y) + minY - offsetY,
          Width: Math.Max(0.0, maxX - minX),
          Height: Math.Max(0.0, maxY - minY),
        }
      } finally {
        ArrayPool[ElementRect].Shared.Return(rented)
      }
    }
  }
}
