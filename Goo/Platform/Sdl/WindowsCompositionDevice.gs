package Goo

import System
import System.Runtime.InteropServices
import System.Threading

@StructLayout(LayoutKind.Sequential)
internal struct WindowsCompositionSwapchainDescription {
  var Width uint32
  var Height uint32
  var Format int32
  var Stereo int32
  var SampleCount uint32
  var SampleQuality uint32
  var Usage uint32
  var BufferCount uint32
  var Scaling int32
  var SwapEffect int32
  var AlphaMode int32
  var Flags uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct WindowsCompositionTextureDescription {
  var Width uint32
  var Height uint32
  var MipLevels uint32
  var ArraySize uint32
  var Format int32
  var SampleCount uint32
  var SampleQuality uint32
  var Usage int32
  var BindFlags uint32
  var CpuAccessFlags uint32
  var MiscFlags uint32
}

internal unsafe sealed class WindowsCompositionDevice {
  internal var Device nint
  internal var Context nint
  internal var Factory nint
  private let gate Object = Object()
  private var composition nint
  private var target nint
  private var visual nint
  private var swapchain nint
  private var backbuffer nint
  private var swapchainWidth uint32
  private var swapchainHeight uint32
  private var attached bool
  private var references int32 = 1

  internal init(hwnd nint, luid uint64) {
    Initialize(hwnd, luid)
  }

  private func Initialize(hwnd nint, luid uint64) {
    var adapter nint
    var immediate nint
    var device nint
    var dxgi nint
    try {
      var identifier = Guid("50c83a1c-e072-4c48-87b0-3630fa36a6d0")
      Check(CreateDXGIFactory1(nint(&identifier), out var factory), "CreateDXGIFactory1")
      Factory = factory
      let enumerate = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](Method(Factory, 12))
      let description = stackalloc[312]uint8
      for index in 0 ... 64 {
        var candidate nint
        let result = enumerate(Factory, uint32(index), &candidate)
        if result == -2005270526 { break }
        Check(result, "EnumAdapters1")
        let describe = cast[unmanaged[Stdcall](nint, *uint8) -> int32](Method(candidate, 10))
        fixed bytes *uint8 = description {
          if describe(candidate, bytes) >= 0 && uint64(Marshal.ReadInt64(nint(bytes), 296)) == luid {
            adapter = candidate
            break
          }
        }
        Release(candidate)
      }
      if adapter == nint(0) { throw InvalidOperationException("No DXGI adapter matches the Vulkan device LUID") }
      Check(D3D11CreateDevice(adapter, 0, nint(0), 0x20u, nint(0), 0u, 7u,
        out device, out var selectedLevel, out immediate), "D3D11CreateDevice")
      Device = Query(device, "8ffde202-a0e7-45df-9e01-e837801b5ea0")
      Context = Query(immediate, "917600da-f58c-4c33-98d8-3e15b390fa24")
      dxgi = Query(device, "54ec77fa-1377-44e6-8c32-88fd5f44c84c")
      identifier = Guid("c37ea93a-e7aa-450d-b16f-9746cb0407f3")
      Check(DCompositionCreateDevice(dxgi, nint(&identifier), out var compositionDevice), "DCompositionCreateDevice")
      composition = compositionDevice
      let createTarget = cast[unmanaged[Stdcall](nint, nint, int32, *nint) -> int32](Method(composition, 6))
      Check(createTarget(composition, hwnd, 0, &target), "CreateTargetForHwnd(bottom)")
      let createVisual = cast[unmanaged[Stdcall](nint, *nint) -> int32](Method(composition, 7))
      Check(createVisual(composition, &visual), "CreateVisual")
      let setRoot = cast[unmanaged[Stdcall](nint, nint) -> int32](Method(target, 3))
      Check(setRoot(target, visual), "SetRoot")
    } catch {
      ReleaseReference()
      rethrow
    } finally {
      Release(dxgi)
      Release(immediate)
      Release(device)
      Release(adapter)
    }
  }

  internal func Retain() WindowsCompositionDevice {
    Interlocked.Increment(ref references)
    return this
  }

  internal func Attach(swapchain nint) {
    let setContent = cast[unmanaged[Stdcall](nint, nint) -> int32](Method(visual, 15))
    Check(setContent(visual, swapchain), "SetContent")
    Commit()
  }

  private func Commit() {
    let commit = cast[unmanaged[Stdcall](nint) -> int32](Method(composition, 3))
    Check(commit(composition), "DirectComposition Commit")
  }

  private func EnsureSwapchainLocked(width uint32, height uint32, out resized bool) bool {
    resized = false
    if swapchain == nint(0) {
      var description = WindowsCompositionSwapchainDescription{
        Width: width, Height: height, Format: 87, SampleCount: 1u,
        Usage: 0x20u, BufferCount: 2u, SwapEffect: 3, AlphaMode: 1 }
      let createSwapchain = cast[unmanaged[Stdcall](nint, nint, *WindowsCompositionSwapchainDescription, nint, *nint) -> int32](
        Method(Factory, 24))
      if createSwapchain(Factory, Device, &description, nint(0), &swapchain) < 0 { return false }
      var identifier = Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
      let getBuffer = cast[unmanaged[Stdcall](nint, uint32, *Guid, *nint) -> int32](Method(swapchain, 9))
      if getBuffer(swapchain, 0u, &identifier, &backbuffer) < 0 { return false }
      swapchainWidth = width
      swapchainHeight = height
      return true
    }
    if swapchainWidth != width || swapchainHeight != height {
      Release(backbuffer)
      backbuffer = nint(0)
      let resizeBuffers = cast[unmanaged[Stdcall](nint, uint32, uint32, uint32, int32, uint32) -> int32](
        Method(swapchain, 13))
      if resizeBuffers(swapchain, 2u, width, height, 87, 0u) < 0 { return false }
      var identifier = Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
      let getBuffer = cast[unmanaged[Stdcall](nint, uint32, *Guid, *nint) -> int32](Method(swapchain, 9))
      if getBuffer(swapchain, 0u, &identifier, &backbuffer) < 0 { return false }
      swapchainWidth = width
      swapchainHeight = height
      resized = true
    }
    return backbuffer != nint(0)
  }

  internal func Present(texture nint, width uint32, height uint32, vsync bool,
    fence nint, value uint64, out nextReady uint64) VkResult {
    nextReady = value
    lock (gate) {
      let wait = cast[unmanaged[Stdcall](nint, nint, uint64) -> int32](Method(Context, 148))
      let signal = cast[unmanaged[Stdcall](nint, nint, uint64) -> int32](Method(Context, 147))
      let copy = cast[unmanaged[Stdcall](nint, nint, nint) -> void](Method(Context, 47))
      let flush = cast[unmanaged[Stdcall](nint) -> void](Method(Context, 111))
      if wait(Context, fence, value) < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      var resized = false
      if !EnsureSwapchainLocked(width, height, out resized) { return VkConstants.VK_ERROR_DEVICE_LOST }
      copy(Context, backbuffer, texture)
      if signal(Context, fence, value + 1uL) < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      nextReady = value + 1uL
      flush(Context)
      let present = cast[unmanaged[Stdcall](nint, uint32, uint32) -> int32](Method(swapchain, 8))
      let result = present(swapchain, if vsync { 1u } else { 0u }, 0u)
      if result < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      if !attached {
        Attach(swapchain)
        attached = true
      } else if resized {
        Commit()
      }
      return VkConstants.VK_SUCCESS
    }
  }

  internal func ReleaseReference() {
    if Interlocked.Decrement(ref references) != 0 { return }
    lock (gate) {
      Release(backbuffer)
      backbuffer = nint(0)
      Release(swapchain)
      swapchain = nint(0)
      Release(visual)
      Release(target)
      Release(composition)
      Release(Context)
      Release(Device)
      Release(Factory)
    }
  }

  shared {
    internal func Method(instance nint, index int32) nint
    -> Marshal.ReadIntPtr(Marshal.ReadIntPtr(instance), index * nint.Size)

    internal func Check(result int32, operation string) {
      if result < 0 { throw ExternalException(operation + " failed: 0x" + result.ToString("x8"), result) }
    }

    internal func Query(instance nint, name string) nint {
      var identifier = Guid(name)
      var result nint
      let query = cast[unmanaged[Stdcall](nint, *Guid, *nint) -> int32](Method(instance, 0))
      Check(query(instance, &identifier, &result), "QueryInterface")
      return result
    }

    internal func Release(instance nint) {
      if instance == nint(0) { return }
      let release = cast[unmanaged[Stdcall](nint) -> uint32](Method(instance, 2))
      release(instance)
    }

    @DllImport("dxgi.dll")
    private func CreateDXGIFactory1(identifier nint, out factory nint) int32;
    @DllImport("d3d11.dll")
    private func D3D11CreateDevice(adapter nint, driverType int32, software nint,
      flags uint32, levels nint, levelCount uint32, sdkVersion uint32,
      out device nint, out selectedLevel int32, out context nint) int32;
    @DllImport("dcomp.dll")
    private func DCompositionCreateDevice(device nint, identifier nint, out composition nint) int32;
  }
}
