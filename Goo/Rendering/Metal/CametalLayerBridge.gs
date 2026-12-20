package Goo

import System
import System.Runtime.InteropServices

/// Bridges an SDL3 macOS NSWindow to a QuartzCore CAMetalLayer via SDL_Metal_CreateView / SDL_Metal_GetLayer.
/// Kept separate from Goo/Platform/Sdl/Bindings so Windows SDL3 export checks never require SDL_Metal_* symbols.
internal sealed class CametalLayerBridge : IDisposable {
  private var metalView nint
  private var metalLayer nint
  private var drawableWidth int32
  private var drawableHeight int32
  private var vsyncEnabled bool = true
  private var framebufferOnly bool = true
  private var presentsWithTransaction bool
  private var disposed bool

  internal init(sdlWindow nint, metalDevice nint, transparent bool, vsync bool) {
    if sdlWindow == nint(0) { throw ArgumentException("SDL window handle is null", "sdlWindow") }
    if metalDevice == nint(0) { throw ArgumentException("MTLDevice handle is null", "metalDevice") }
    MetalAbi.EnsureFrameworksLoaded()
    vsyncEnabled = vsync
    metalView = SDL_Metal_CreateView(sdlWindow)
    if metalView == nint(0) {
      throw GraphicsUnavailableException("SDL_Metal_CreateView failed for macOS window")
    }
    metalLayer = SDL_Metal_GetLayer(metalView)
    if metalLayer == nint(0) {
      SDL_Metal_DestroyView(metalView)
      metalView = nint(0)
      throw GraphicsUnavailableException("SDL_Metal_GetLayer returned a null CAMetalLayer")
    }
    MetalAbi.SendVoidPtr(metalLayer, SelSetDevice, metalDevice)
    // Keep the last drawable at its original pixel size until the next one arrives.
    MetalAbi.SendVoidPtr(metalLayer, MetalAbi.Selector("setContentsGravity:"), MetalAbi.TopLeftGravity(metalLayer))
    MetalAbi.SendVoidUInt64(metalLayer, SelSetPixelFormat, uint64(MtlPixelFormat.BGRA8Unorm))
    MetalAbi.SendVoidBool(metalLayer, SelSetOpaque, transparent ? uint8(0) : uint8(1))
    MetalAbi.SendVoidBool(metalLayer, SelSetDisplaySyncEnabled, vsync ? uint8(1) : uint8(0))
    MetalAbi.SendVoidBool(metalLayer, SelSetFramebufferOnly, uint8(1))
    MetalAbi.SendVoidUInt64(metalLayer, SelSetMaximumDrawableCount, 3uL)
    MetalAbi.SendVoidBool(metalLayer, SelSetAllowsNextDrawableTimeout, uint8(1))
  }

  internal prop Layer nint { get -> metalLayer }
  internal prop DrawableWidth int32 { get -> drawableWidth }
  internal prop DrawableHeight int32 { get -> drawableHeight }
  internal prop VSync bool { get -> vsyncEnabled }

  internal func ConfigureSize(pixelWidth int32, pixelHeight int32, contentsScale float64) {
    ObjectDisposedException.ThrowIf(disposed, "CametalLayerBridge")
    if pixelWidth <= 0 || pixelHeight <= 0 { return }
    // A display change can keep the same pixel dimensions at a different scale.
    if contentsScale > 0.0 {
      MetalAbi.SendVoidDouble(metalLayer, SelSetContentsScale, contentsScale)
    }
    if drawableWidth == pixelWidth && drawableHeight == pixelHeight { return }
    drawableWidth = pixelWidth
    drawableHeight = pixelHeight
    MetalAbi.SendVoidSize(metalLayer, SelSetDrawableSize,
      CgSize{ Width: float64(pixelWidth), Height: float64(pixelHeight) })
  }

  internal func SetVSync(enabled bool) {
    ObjectDisposedException.ThrowIf(disposed, "CametalLayerBridge")
    if vsyncEnabled == enabled { return }
    vsyncEnabled = enabled
    MetalAbi.SendVoidBool(metalLayer, SelSetDisplaySyncEnabled, enabled ? uint8(1) : uint8(0))
  }

  internal func SetFramebufferOnly(value bool) {
    ObjectDisposedException.ThrowIf(disposed, "CametalLayerBridge")
    if framebufferOnly == value { return }
    framebufferOnly = value
    MetalAbi.SendVoidBool(metalLayer, SelSetFramebufferOnly, value ? uint8(1) : uint8(0))
  }

  internal prop PresentsWithTransaction bool { get -> presentsWithTransaction }

  internal func NextDrawable(transactional bool) nint {
    ObjectDisposedException.ThrowIf(disposed, "CametalLayerBridge")
    if presentsWithTransaction != transactional {
      MetalAbi.SendVoidBool(metalLayer, SelSetPresentsWithTransaction, transactional ? uint8(1) : uint8(0))
      presentsWithTransaction = transactional
    }
    return MetalAbi.SendPtr(metalLayer, SelNextDrawable)
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    metalLayer = nint(0)
    if metalView != nint(0) {
      SDL_Metal_DestroyView(metalView)
      metalView = nint(0)
    }
  }

  shared {
    private let SelSetDevice nint = MetalAbi.Selector("setDevice:")
    private let SelSetPixelFormat nint = MetalAbi.Selector("setPixelFormat:")
    private let SelSetDrawableSize nint = MetalAbi.Selector("setDrawableSize:")
    private let SelSetContentsScale nint = MetalAbi.Selector("setContentsScale:")
    private let SelSetDisplaySyncEnabled nint = MetalAbi.Selector("setDisplaySyncEnabled:")
    private let SelSetFramebufferOnly nint = MetalAbi.Selector("setFramebufferOnly:")
    private let SelSetOpaque nint = MetalAbi.Selector("setOpaque:")
    private let SelSetMaximumDrawableCount nint = MetalAbi.Selector("setMaximumDrawableCount:")
    private let SelSetAllowsNextDrawableTimeout nint = MetalAbi.Selector("setAllowsNextDrawableTimeout:")
    private let SelSetPresentsWithTransaction nint = MetalAbi.Selector("setPresentsWithTransaction:")
    private let SelNextDrawable nint = MetalAbi.Selector("nextDrawable")

    @DllImport("SDL3", EntryPoint: "SDL_Metal_CreateView", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Metal_CreateView(window nint) nint;

    @DllImport("SDL3", EntryPoint: "SDL_Metal_GetLayer", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Metal_GetLayer(view nint) nint;

    @DllImport("SDL3", EntryPoint: "SDL_Metal_DestroyView", CallingConvention: CallingConvention.Cdecl)
    private func SDL_Metal_DestroyView(view nint);
  }
}
