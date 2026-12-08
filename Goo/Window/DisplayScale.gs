package Goo

import System
import System.Numerics

internal class DisplayScale {
  shared {
    internal func ResolveContentScale(width int32, height int32, fbWidth int32, fbHeight int32,
      displayScale float32, pixelDensity float32 = 0.0F) float64 {
      if !(displayScale > 0.0F) || !Single.IsFinite(displayScale) { return 1.0 }
      let density = if pixelDensity > 0.0F && Single.IsFinite(pixelDensity) {
        float64(pixelDensity)
      } else if width > 0 && fbWidth > 0 {
        float64(fbWidth) / float64(width)
      } else { 1.0 }
      if !(density > 0.0) || !Double.IsFinite(density) { return 1.0 }
      let ratio = float64(displayScale) / density
      return Math.Abs(ratio - 1.0) < 0.01 ? 1.0 : Math.Clamp(ratio, 0.5, 4.0)
    }

    /// Resolves the content scale a window will report once it opens on a display.
    /// SDL reports a window's display scale as the display content scale on Wayland
    /// and as that content scale times the pixel density on other platforms.
    internal func ResolveInitialContentScale(displayContentScale float32, pixelDensity float32,
      windowScaleIncludesDensity bool) float64 {
      let displayScale = windowScaleIncludesDensity ? displayContentScale : displayContentScale * pixelDensity
      return ResolveContentScale(1, 1, 1, 1, displayScale, pixelDensity)
    }

    internal func DpiScale(width int32, height int32, fbWidth int32, fbHeight int32,
      displayScale float32 = 0.0F) Vector2 {
      if width <= 0 || height <= 0 || fbWidth <= 0 || fbHeight <= 0 { return Vector2(1.0F, 1.0F) }
      var scaleX = float64(fbWidth) / float64(width)
      var scaleY = float64(fbHeight) / float64(height)
      if displayScale > 0.0F && Single.IsFinite(displayScale)
        && Math.Abs(float64(fbWidth) - float64(width) * float64(displayScale)) < 1.0
        && Math.Abs(float64(fbHeight) - float64(height) * float64(displayScale)) < 1.0 {
        scaleX = float64(displayScale)
        scaleY = float64(displayScale)
      }
      return Vector2(float32(scaleX), float32(scaleY))
    }

    internal func UnscaledLogicalSize(size int32, contentScale float64) int32 {
      if size <= 0 || !(contentScale > 0.0) || !Double.IsFinite(contentScale) || Math.Abs(contentScale - 1.0) < 0.01 {
        return size
      }
      return Math.Max(1, int32(Math.Round(float64(size) / contentScale)))
    }

    internal func ResolveWindowMetrics(width int32, height int32, fbWidth int32, fbHeight int32,
      displayScale float32, pixelDensity float32 = 0.0F) WindowMetrics {
      var logicalWidth = width
      var logicalHeight = height
      var scaleX = width > 0 && fbWidth > 0 ? float64(fbWidth) / float64(width) : 0.0
      var scaleY = height > 0 && fbHeight > 0 ? float64(fbHeight) / float64(height) : 0.0
      if scaleX > 0.0 && scaleY > 0.0 && displayScale > 0.0F && Single.IsFinite(displayScale) {
        if Math.Abs(float64(fbWidth) - float64(width) * float64(displayScale)) < 1.0
          && Math.Abs(float64(fbHeight) - float64(height) * float64(displayScale)) < 1.0 {
          scaleX = float64(displayScale)
          scaleY = float64(displayScale)
        } else {
          let content = ResolveContentScale(width, height, fbWidth, fbHeight, displayScale, pixelDensity)
          if content != 1.0 {
            scaleX *= content
            scaleY *= content
            logicalWidth = UnscaledLogicalSize(width, content)
            logicalHeight = UnscaledLogicalSize(height, content)
          }
        }
      }
      return WindowMetrics{
        NativeWidth: logicalWidth,
        NativeHeight: logicalHeight,
        FramebufferWidth: fbWidth,
        FramebufferHeight: fbHeight,
        DisplayScaleX: scaleX,
        DisplayScaleY: scaleY,
      }
    }
  }
}

internal func DpiScale(width int32, height int32, fbWidth int32, fbHeight int32,
  displayScale float32 = 0.0F) Vector2 ->
  DisplayScale.DpiScale(width, height, fbWidth, fbHeight, displayScale)
