package Goo.Wasm

import Goo
import Goo.Wasm.Interop
import System
import System.Runtime.InteropServices

internal sealed class Canvas2dSurfaceHost : SoftwareSurfaceHost {
  private let handle int32

  internal init(handle int32) {
    this.handle = handle
  }

  public func CreateSoftwarePresenter() SoftwarePresenter -> Canvas2dSoftwarePresenter(handle)
}

internal sealed class Canvas2dSoftwarePresenter : SoftwarePresenter {
  private let handle int32
  private var scratch []uint8 = Array.Empty[uint8]()

  internal init(handle int32) {
    this.handle = handle
  }

  public prop SupportsPerPixelAlpha bool { get -> true }

  public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
    if width <= 0 || height <= 0 { return true }
    let dx = Math.Max(0, damage.X)
    let dy = Math.Max(0, damage.Y)
    let right = Math.Min(width, damage.X + damage.Width)
    let bottom = Math.Min(height, damage.Y + damage.Height)
    let dw = right - dx
    let dh = bottom - dy
    if dw <= 0 || dh <= 0 { return true }
    let needed = dw * dh * 4
    if scratch.Length < needed {
      scratch = GC.AllocateUninitializedArray[uint8](Math.Max(needed, scratch.Length * 2))
    }
    var dst = 0
    for row in 0 ... dh {
      let rowBase = (dy + row) * width + dx
      for col in 0 ... dw {
        let word = pixels[rowBase + col]
        let a = word >> 24
        if a == 255u {
          scratch[dst] = uint8((word >> 16) & 255u)
          scratch[dst + 1] = uint8((word >> 8) & 255u)
          scratch[dst + 2] = uint8(word & 255u)
          scratch[dst + 3] = uint8(255)
        } else if a == 0u {
          scratch[dst] = uint8(0)
          scratch[dst + 1] = uint8(0)
          scratch[dst + 2] = uint8(0)
          scratch[dst + 3] = uint8(0)
        } else {
          let half = a >> 1
          let r = ((word >> 16) & 255u) * 255u + half
          let g = ((word >> 8) & 255u) * 255u + half
          let b = (word & 255u) * 255u + half
          scratch[dst] = uint8(Math.Min(255u, r / a))
          scratch[dst + 1] = uint8(Math.Min(255u, g / a))
          scratch[dst + 2] = uint8(Math.Min(255u, b / a))
          scratch[dst + 3] = uint8(a)
        }
        dst += 4
      }
    }
    let pin = GCHandle.Alloc(scratch, GCHandleType.Pinned)
    try {
      BrowserInterop.Present2D(handle, int32(pin.AddrOfPinnedObject()), dx, dy, dw, dh)
    } finally {
      pin.Free()
    }
    return true
  }

  public func Dispose() {
    scratch = Array.Empty[uint8]()
  }
}
