package Goo

import System

/// Hosts a Goo tree in a native window.
public partial class Window {
  private var nativePointer Point?

  internal func NativeResizable() bool -> if let native = host { native.NativeResizable } else { false }

  internal func queueNativeMetrics(logicalWidth int32, logicalHeight int32,
    nativeWidth int32, nativeHeight int32) {
      pendingLogicalWidth = logicalWidth
      pendingLogicalHeight = logicalHeight
      pendingFramebufferWidth = nativeWidth
      pendingFramebufferHeight = nativeHeight
      pendingMetrics = true
      MetricSubscriptions.ReportWindowMetrics(this,
        DisplayScale.ResolveWindowMetrics(logicalWidth, logicalHeight, nativeWidth, nativeHeight,
          host?.DisplayScale ?? 0.0F, host?.PixelDensity ?? 0.0F))
    }

  internal func hitTest(x int32, y int32) WindowHitResult {
    let fullSizeContent = decorated && contentUnderTitlebar && OperatingSystem.IsMacOS()
    if (decorated && !fullSizeContent) || IsInputBlocked {
      return WindowHitResult.Normal
    }

    guard let n = node else {
      return WindowHitResult.Normal
    }
    let px = float32(x)
    let py = float32(y)
    let controlsRect = (host as SdlHost?)?.TitlebarControlsRect
    if fullSizeContent {
      if let controls = controlsRect {
        if px >= controls.X && px < controls.X + controls.Width && py < controls.Height {
          return WindowHitResult.Normal
        }
      }
    }
    let layoutX = float32(float64(px) / NativeScale)
    let layoutY = float32(float64(py) / NativeScale)
    let info = input.HitInfo(n, layoutX, layoutY)
    if !decorated && resizable && state == WindowState.Normal {
      let scale = NativeScale
      let outsideBorder = host?.OutsideResizeBorder == true
      let cornerSquare = resizeBand * scale
      let corner = Math.Max(2.0 * resizeBand, 16.0) * scale
      let width = float32(host?.LogicalWidth ?? this.width)
      let height = float32(host?.LogicalHeight ?? this.height)
      let insideCorner = outsideBorder && px >= 0 && px < width && py >= 0 && py < height
        && (px < cornerSquare || px >= width - cornerSquare)
        && (py < cornerSquare || py >= height - cornerSquare)
      let band = !outsideBorder || insideCorner ? cornerSquare : 0.0
      let onLeft = px < band
      let onRight = px >= width - band
      let onTop = py < band
      let onBottom = py >= height - band
      let constraints = if onLeft || onRight || onTop || onBottom { ResizeConstraints } else { WindowResizeConstraints.None }
      let nearLeft = px < corner && (constraints & WindowResizeConstraints.Left) == WindowResizeConstraints.None
      let nearRight = px >= width - corner && (constraints & WindowResizeConstraints.Right) == WindowResizeConstraints.None
      let nearTop = py < corner && (constraints & WindowResizeConstraints.Top) == WindowResizeConstraints.None
      let nearBottom = py >= height - corner && (constraints & WindowResizeConstraints.Bottom) == WindowResizeConstraints.None
      let left = onLeft && nearLeft
      let right = onRight && nearRight
      let top = onTop && nearTop
      let bottom = onBottom && nearBottom

      if (top && nearLeft) || (left && nearTop) {
        return WindowHitResult.TopLeft
      }
      if (top && nearRight) || (right && nearTop) {
        return WindowHitResult.TopRight
      }
      if (bottom && nearLeft) || (left && nearBottom) {
        return WindowHitResult.BottomLeft
      }
      if (bottom && nearRight) || (right && nearBottom) {
        return WindowHitResult.BottomRight
      }
      if (top || bottom || left || right) && !info.HasActivation && !input.ScrollbarAt(n, layoutX, layoutY) {
        if top {
          return WindowHitResult.Top
        }
        if bottom {
          return WindowHitResult.Bottom
        }
        return left ? WindowHitResult.Left : WindowHitResult.Right
      }
    }
    if info.MaximizeButton {
      return WindowHitResult.MaximizeButton
    }
    if info.HasContent {
      return WindowHitResult.Normal
    }
    let titlebarHeight = controlsRect?.Height ?? 0.0
    return info.DragsWindow || (fullSizeContent && py < titlebarHeight)
      ? WindowHitResult.Draggable : WindowHitResult.Normal
  }

  internal func DispatchSmokeClick(bounds ElementRect) {
    requireUiThread("Window.DispatchSmokeClick")
    let centerX = float64(bounds.X) + float64(bounds.Width) * 0.5
    let centerY = float64(bounds.Y) + float64(bounds.Height) * 0.5
    let nativeX = int32(Math.Round(centerX * NativeScale))
    let nativeY = int32(Math.Round(centerY * NativeScale))
    if hitTest(nativeX, nativeY) != WindowHitResult.Normal {
      return
    }
    let logicalX = centerX * UiScale
    let logicalY = centerY * UiScale
    PlatformInputHost.PointerMove(0L, PointerDevice.Mouse, logicalX, logicalY, modifiers, 0.0F)
    PlatformInputHost.PointerPress(0L, PointerDevice.Mouse, logicalX, logicalY, PointerButton.Primary, modifiers, 1.0F)
    PlatformInputHost.PointerRelease(0L, PointerDevice.Mouse, logicalX, logicalY, PointerButton.Primary, modifiers, 0.0F)
  }
}
