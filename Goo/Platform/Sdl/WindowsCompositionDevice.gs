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

@StructLayout(LayoutKind.Sequential)
private struct WindowsCompositionBox {
  var Left uint32
  var Top uint32
  var Front uint32
  var Right uint32
  var Bottom uint32
  var Back uint32
}

@StructLayout(LayoutKind.Sequential)
private unsafe struct WindowsPresentParameters {
  var DirtyRectsCount uint32
  var DirtyRects *WindowsRect
  var ScrollRect nint
  var ScrollOffset nint
}

internal unsafe sealed class WindowsCompositionDevice {
  internal let Hwnd nint
  internal let Luid uint64
  internal var Device nint
  internal var Context nint
  internal var Factory nint
  private let gate Object = Object()
  private var composition nint
  private var target nint
  private var visual nint
  private var swapchain nint
  private var backbuffer nint
  private var backbufferRtv nint
  private var swapchainWidth uint32
  private var swapchainHeight uint32
  private var presentedWidth uint32
  private var presentedHeight uint32
  private var cleanSwapchainBuffers uint32
  private var disableDirtyRects bool
  private var fenceEvent nint
  private var attached bool
  private var references int32 = 1
  private var verifyDetach bool
  private var detachFailure string?

  internal init(hwnd nint, luid uint64) {
    Hwnd = hwnd
    Luid = luid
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
      let luidOffset = if nint.Size == 8 { 296 } else { 284 }
      let description = stackalloc[312]uint8
      for index in 0 ... 64 {
        var candidate nint
        let result = enumerate(Factory, uint32(index), &candidate)
        if result == -2005270526 { break }
        Check(result, "EnumAdapters1")
        let describe = cast[unmanaged[Stdcall](nint, *uint8) -> int32](Method(candidate, 10))
        fixed bytes *uint8 = description {
          if describe(candidate, bytes) >= 0 && uint64(Marshal.ReadInt64(nint(bytes), luidOffset)) == luid {
            adapter = candidate
            break
          }
        }
        Release(candidate)
      }
      if adapter == nint(0) { throw InvalidOperationException("No DXGI adapter matches the Vulkan device LUID") }
      let deviceResult = D3D11CreateDevice(adapter, 0, nint(0), 0x20u, nint(0), 0u, 7u,
        out device, out var selectedLevel, out immediate)
      if VulkanDiagnostics.Enabled {
        Console.Error.WriteLine("DirectComposition create hwnd=$hwnd d3d=hardware-adapter D3D11CreateDevice=0x${deviceResult.ToString("x8")}")
      }
      Check(deviceResult, "D3D11CreateDevice")
      Device = Query(device, "8ffde202-a0e7-45df-9e01-e837801b5ea0")
      Context = Query(immediate, "917600da-f58c-4c33-98d8-3e15b390fa24")
      dxgi = Query(device, "54ec77fa-1377-44e6-8c32-88fd5f44c84c")
      identifier = Guid("c37ea93a-e7aa-450d-b16f-9746cb0407f3")
      var compositionDevice nint
      try {
        Check(DCompositionCreateDevice2(dxgi, nint(&identifier), out compositionDevice), "DCompositionCreateDevice2")
      } catch (_ EntryPointNotFoundException) {
        Check(DCompositionCreateDevice(dxgi, nint(&identifier), out compositionDevice), "DCompositionCreateDevice")
      }
      composition = compositionDevice
      let createTarget = cast[unmanaged[Stdcall](nint, nint, int32, *nint) -> int32](Method(composition, 6))
      Check(createTarget(composition, hwnd, 0, &target), "CreateTargetForHwnd")
      let createVisual = cast[unmanaged[Stdcall](nint, *nint) -> int32](Method(composition, 7))
      Check(createVisual(composition, &visual), "CreateVisual")
      let setInterp = cast[unmanaged[Stdcall](nint, int32) -> int32](Method(visual, 11))
      Check(setInterp(visual, 0), "SetBitmapInterpolationMode")
      let setBorder = cast[unmanaged[Stdcall](nint, int32) -> int32](Method(visual, 12))
      Check(setBorder(visual, 1), "SetBorderMode")
      let setRoot = cast[unmanaged[Stdcall](nint, nint) -> int32](Method(target, 3))
      Check(setRoot(target, visual), "SetRoot")
      fenceEvent = CreateEventW(nint(0), 0, 0, nint(0))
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

  internal func IsHealthy() bool {
    lock (gate) {
      if Device == nint(0) || Context == nint(0) || composition == nint(0)
        || target == nint(0) || visual == nint(0) { return false }
      let removedReason = cast[unmanaged[Stdcall](nint) -> int32](Method(Device, 39))
      if removedReason(Device) != 0 { return false }
      var valid int32 = 0
      let checkState = cast[unmanaged[Stdcall](nint, *int32) -> int32](Method(composition, 26))
      return checkState(composition, &valid) >= 0 && valid != 0
    }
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
        Usage: 0x20u, BufferCount: 3u, SwapEffect: 3, AlphaMode: 1 }
      let createSwapchain = cast[unmanaged[Stdcall](nint, nint, *WindowsCompositionSwapchainDescription, nint, *nint) -> int32](
        Method(Factory, 24))
      if createSwapchain(Factory, Device, &description, nint(0), &swapchain) < 0 { return false }
      var identifier = Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
      let getBuffer = cast[unmanaged[Stdcall](nint, uint32, *Guid, *nint) -> int32](Method(swapchain, 9))
      if getBuffer(swapchain, 0u, &identifier, &backbuffer) < 0 { return false }
      let createRtv = cast[unmanaged[Stdcall](nint, nint, nint, *nint) -> int32](Method(Device, 9))
      if createRtv(Device, backbuffer, nint(0), &backbufferRtv) < 0 { return false }
      swapchainWidth = width
      swapchainHeight = height
      cleanSwapchainBuffers = 0u
      return true
    }
    if swapchainWidth != width || swapchainHeight != height {
      Release(backbufferRtv)
      backbufferRtv = nint(0)
      Release(backbuffer)
      backbuffer = nint(0)
      let resizeBuffers = cast[unmanaged[Stdcall](nint, uint32, uint32, uint32, int32, uint32) -> int32](
        Method(swapchain, 13))
      if resizeBuffers(swapchain, 3u, width, height, 87, 0u) < 0 { return false }
      var identifier = Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
      let getBuffer = cast[unmanaged[Stdcall](nint, uint32, *Guid, *nint) -> int32](Method(swapchain, 9))
      if getBuffer(swapchain, 0u, &identifier, &backbuffer) < 0 { return false }
      let createRtv = cast[unmanaged[Stdcall](nint, nint, nint, *nint) -> int32](Method(Device, 9))
      if createRtv(Device, backbuffer, nint(0), &backbufferRtv) < 0 { return false }
      swapchainWidth = width
      swapchainHeight = height
      cleanSwapchainBuffers = 0u
      resized = true
    }
    return backbuffer != nint(0) && backbufferRtv != nint(0)
  }

  internal func Present(texture nint, activeWidth uint32, activeHeight uint32,
    capacityWidth uint32, capacityHeight uint32, damage VulkanDamageRegion, partial bool,
    vsync bool, fence nint, value uint64, out nextReady uint64) VkResult {
    nextReady = value
    lock (gate) {
      let wait = cast[unmanaged[Stdcall](nint, nint, uint64) -> int32](Method(Context, 148))
      let signal = cast[unmanaged[Stdcall](nint, nint, uint64) -> int32](Method(Context, 147))
      let copyRegion = cast[unmanaged[Stdcall](nint, nint, uint32, uint32, uint32, uint32, nint, uint32, *WindowsCompositionBox) -> void](Method(Context, 46))
      let flush = cast[unmanaged[Stdcall](nint) -> void](Method(Context, 111))
      if wait(Context, fence, value) < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      var swapchainResized = false
      if !EnsureSwapchainLocked(capacityWidth, capacityHeight, out swapchainResized) { return VkConstants.VK_ERROR_DEVICE_LOST }
      if !attached || swapchainResized || activeWidth != presentedWidth || activeHeight != presentedHeight {
        cleanSwapchainBuffers = 0u
      }
      let syncInfo = ResolvePresentSyncInterval(attached, swapchainResized,
        presentedWidth, presentedHeight, activeWidth, activeHeight, vsync)
      let syncInterval = syncInfo.Item1
      let pureGrow = syncInfo.Item2
      let maxW = int32(activeWidth)
      let maxH = int32(activeHeight)
      let left = Math.Clamp(damage.X, 0, maxW)
      let top = Math.Clamp(damage.Y, 0, maxH)
      let right = Math.Clamp(damage.X + damage.Width, 0, maxW)
      let bottom = Math.Clamp(damage.Y + damage.Height, 0, maxH)
      let usePartial = !disableDirtyRects && attached && !swapchainResized
        && cleanSwapchainBuffers >= 3u
        && activeWidth == presentedWidth && activeHeight == presentedHeight
        && partial && left < right && top < bottom
      if usePartial {
        var box = WindowsCompositionBox{
          Left: uint32(left), Top: uint32(top), Front: 0u,
          Right: uint32(right), Bottom: uint32(bottom), Back: 1u }
        copyRegion(Context, backbuffer, 0u, uint32(left), uint32(top), 0u, texture, 0u, &box)
        if signal(Context, fence, value + 1uL) < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
        nextReady = value + 1uL
        flush(Context)
        var dirtyRect = WindowsRect(left, top, right, bottom)
        var presentParams = WindowsPresentParameters{ DirtyRectsCount: 1u, DirtyRects: &dirtyRect }
        let present1 = cast[unmanaged[Stdcall](nint, uint32, uint32, *WindowsPresentParameters) -> int32](Method(swapchain, 22))
        let result = present1(swapchain, syncInterval, 0u, &presentParams)
        if result == -2005270527 {
          disableDirtyRects = true
          cleanSwapchainBuffers = 0u
          return VkConstants.VK_SUCCESS
        }
        if result < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
        return VkConstants.VK_SUCCESS
      }
      if cleanSwapchainBuffers < 3u && (activeWidth < capacityWidth || activeHeight < capacityHeight) {
        let zeroColor * float32 = stackalloc[4]float32
        zeroColor[0] = 0.0F
        zeroColor[1] = 0.0F
        zeroColor[2] = 0.0F
        zeroColor[3] = 0.0F
        let marginRects * WindowsRect = stackalloc[2]WindowsRect
        var rectCount uint32 = 0u
        if activeWidth < capacityWidth {
          marginRects[int32(rectCount)] = WindowsRect(int32(activeWidth), 0, int32(capacityWidth), int32(activeHeight))
          rectCount++
        }
        if activeHeight < capacityHeight {
          marginRects[int32(rectCount)] = WindowsRect(0, int32(activeHeight), int32(capacityWidth), int32(capacityHeight))
          rectCount++
        }
        if rectCount != 0u {
          let clearView = cast[unmanaged[Stdcall](nint, nint, *float32, *WindowsRect, uint32) -> void](Method(Context, 132))
          clearView(Context, backbufferRtv, zeroColor, marginRects, rectCount)
        }
      }
      var box = WindowsCompositionBox{ Left: 0u, Top: 0u, Front: 0u, Right: activeWidth, Bottom: activeHeight, Back: 1u }
      copyRegion(Context, backbuffer, 0u, 0u, 0u, 0u, texture, 0u, &box)
      if signal(Context, fence, value + 1uL) < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      nextReady = value + 1uL
      flush(Context)
      if pureGrow && fenceEvent != nint(0) {
        let getCompleted = cast[unmanaged[Stdcall](nint) -> uint64](Method(fence, 8))
        if getCompleted(fence) < value + 1uL {
          let setEvent = cast[unmanaged[Stdcall](nint, uint64, nint) -> int32](Method(fence, 9))
          if setEvent(fence, value + 1uL, fenceEvent) >= 0 {
            WaitForSingleObject(fenceEvent, 50u)
          }
        }
      }
      let present = cast[unmanaged[Stdcall](nint, uint32, uint32) -> int32](Method(swapchain, 8))
      let result = present(swapchain, syncInterval, 0u)
      if result < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      if cleanSwapchainBuffers < 3u { cleanSwapchainBuffers++ }
      presentedWidth = activeWidth
      presentedHeight = activeHeight
      if !attached {
        Attach(swapchain)
        attached = true
      } else if swapchainResized {
        Commit()
      }
      return VkConstants.VK_SUCCESS
    }
  }

  internal func ReleaseReferenceAfterDeviceLoss() string? {
    verifyDetach = true
    ReleaseReference()
    return detachFailure
  }

  internal func ReleaseReference() {
    if Interlocked.Decrement(ref references) != 0 { return }
    lock (gate) {
      var contentResult int32
      var rootResult int32
      var commitResult int32
      var waitResult int32
      if visual != nint(0) {
        let setContent = cast[unmanaged[Stdcall](nint, nint) -> int32](Method(visual, 15))
        contentResult = setContent(visual, nint(0))
      }
      if target != nint(0) {
        let setRoot = cast[unmanaged[Stdcall](nint, nint) -> int32](Method(target, 3))
        rootResult = setRoot(target, nint(0))
      }
      if composition != nint(0) {
        let commit = cast[unmanaged[Stdcall](nint) -> int32](Method(composition, 3))
        commitResult = commit(composition)
        if verifyDetach && commitResult >= 0 {
          let waitForCommit = cast[unmanaged[Stdcall](nint) -> int32](Method(composition, 4))
          waitResult = waitForCommit(composition)
        }
      }
      if fenceEvent != nint(0) {
        CloseHandle(fenceEvent)
        fenceEvent = nint(0)
      }
      Release(backbufferRtv)
      backbufferRtv = nint(0)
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
      let failed = contentResult < 0 || rootResult < 0 || commitResult < 0 || waitResult < 0
      if verifyDetach && (failed || VulkanDiagnostics.Enabled) {
        let result = "DirectComposition detach d3d=hardware-adapter hwnd=${Hwnd} SetContent=0x${contentResult.ToString("x8")}"
          + " SetRoot=0x${rootResult.ToString("x8")} Commit=0x${commitResult.ToString("x8")}"
          + " WaitForCommitCompletion=0x${waitResult.ToString("x8")}"
        Console.Error.WriteLine(result)
        if failed { detachFailure = result }
      }
    }
  }

  shared {
    internal func ResolvePresentSyncInterval(attached bool, swapchainResized bool,
      presentedWidth uint32, presentedHeight uint32,
      activeWidth uint32, activeHeight uint32, vsync bool) (uint32, bool) {
      let anyShrink = attached && !swapchainResized
        && (activeWidth < presentedWidth || activeHeight < presentedHeight)
      let pureGrow = !attached || swapchainResized
        || (!anyShrink && (activeWidth > presentedWidth || activeHeight > presentedHeight))
      let syncInterval = if pureGrow { 0u } else if anyShrink { 1u } else if vsync { 1u } else { 0u }
      return (syncInterval, pureGrow)
    }

    internal func TryGetPreferredAdapterLuid(hwnd nint) uint64 {
      if !OperatingSystem.IsWindows() { return 0uL }
      var factory nint
      try {
        let targetMonitor = if hwnd != nint(0) { MonitorFromWindow(hwnd, 2u) } else { nint(0) }
        var identifier = Guid("50c83a1c-e072-4c48-87b0-3630fa36a6d0")
        if CreateDXGIFactory1(nint(&identifier), out factory) < 0 || factory == nint(0) { return 0uL }
        let enumerate = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](Method(factory, 12))
        let luidOffset = if nint.Size == 8 { 296 } else { 284 }
        let flagsOffset = luidOffset + 8
        let description = stackalloc[312]uint8
        let outputDescription = stackalloc[96]uint8
        var firstHardwareLuid uint64 = 0uL
        for index in 0 ... 64 {
          var candidate nint
          let result = enumerate(factory, uint32(index), &candidate)
          if result == -2005270526 || result < 0 || candidate == nint(0) { break }
          try {
            let describe = cast[unmanaged[Stdcall](nint, *uint8) -> int32](Method(candidate, 10))
            var luid uint64 = 0uL
            var software = false
            fixed bytes *uint8 = description {
              if describe(candidate, bytes) < 0 { continue }
              luid = uint64(Marshal.ReadInt64(nint(bytes), luidOffset))
              software = (uint32(Marshal.ReadInt32(nint(bytes), flagsOffset)) & 2u) != 0u
            }
            if software || luid == 0uL { continue }
            if firstHardwareLuid == 0uL { firstHardwareLuid = luid }
            if targetMonitor == nint(0) { return luid }
            let enumOutputs = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](Method(candidate, 7))
            for outputIndex in 0 ... 64 {
              var output nint
              let outputResult = enumOutputs(candidate, uint32(outputIndex), &output)
              if outputResult == -2005270526 || outputResult < 0 || output == nint(0) { break }
              try {
                let describeOutput = cast[unmanaged[Stdcall](nint, *uint8) -> int32](Method(output, 7))
                fixed outBytes *uint8 = outputDescription {
                  if describeOutput(output, outBytes) >= 0
                    && Marshal.ReadIntPtr(nint(outBytes), 88) == targetMonitor {
                    return luid
                  }
                }
              } finally {
                Release(output)
              }
            }
          } finally {
            Release(candidate)
          }
        }
        return firstHardwareLuid
      } catch (_ DllNotFoundException) { return 0uL }
      catch (_ EntryPointNotFoundException) { return 0uL }
      finally {
        Release(factory)
      }
    }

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
    private func DCompositionCreateDevice2(renderingDevice nint, identifier nint, out composition nint) int32;
    @DllImport("dcomp.dll")
    private func DCompositionCreateDevice(device nint, identifier nint, out composition nint) int32;
    @DllImport("user32.dll")
    private func MonitorFromWindow(window nint, flags uint32) nint;
    @DllImport("kernel32.dll")
    private func CreateEventW(attributes nint, manualReset int32, initialState int32, name nint) nint;
    @DllImport("kernel32.dll")
    private func WaitForSingleObject(handle nint, milliseconds uint32) uint32;
    @DllImport("kernel32.dll")
    private func CloseHandle(handle nint) int32;
  }
}
