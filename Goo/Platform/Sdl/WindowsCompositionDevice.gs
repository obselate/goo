package Goo

import System
import System.Runtime.InteropServices
import System.Threading

@StructLayout(LayoutKind.Sequential)
internal data struct DxgiSwapDesc(Width uint32, Height uint32, Format int32, Stereo int32,
  SampleCount uint32, SampleQuality uint32, Usage uint32, BufferCount uint32, Scaling int32,
  SwapEffect int32, AlphaMode int32, Flags uint32) { }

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
private data struct D3dBox(Left uint32, Top uint32, Front uint32, Right uint32,
  Bottom uint32, Back uint32) { }

@StructLayout(LayoutKind.Sequential)
private data struct DxgiPresParams(DirtyRectsCount uint32, DirtyRects nint,
  ScrollRect nint = default(nint), ScrollOffset nint = default(nint)) { }

internal unsafe sealed class WindowsCompositionDevice {
  internal let Hwnd nint
  internal let Luid uint64
  internal let Opaque bool
  internal var Device nint
  internal var Context nint
  internal var Factory nint
  private let gate Object = Object()
  private var comp nint
  private var target nint
  private var visual nint
  private var swapchain nint
  private var backbuffer nint
  private var backbufferRtv nint
  private var scW uint32
  private var scH uint32
  private var presW uint32
  private var presH uint32
  private var cleanBufs uint32
  private var noDirtyRects bool
  private var fenceEvent nint
  private var attached bool
  private var references int32 = 1
  private var verifyDetach bool
  private var detachFailure string?

  internal init(hwnd nint, luid uint64, opaque bool = false) {
    Hwnd = hwnd
    Luid = luid
    Opaque = opaque
    var adapter nint
    var imm nint
    var dev nint
    var dxgi nint
    try {
      var id = Guid("50c83a1c-e072-4c48-87b0-3630fa36a6d0")
      Check(CreateDXGIFactory1(nint(&id), out Factory), "CreateDXGIFactory1")
      adapter = FindAdapter(Factory, luid, nint(0), out var _luid)
      if adapter == nint(0) { throw InvalidOperationException("No DXGI adapter matches Vulkan LUID") }
      Check(D3D11CreateDevice(adapter, 0, nint(0), 0x20u, nint(0), 0u, 7u,
        out dev, out var _lvl, out imm), "D3D11CreateDevice")
      Device = Query(dev, "8ffde202-a0e7-45df-9e01-e837801b5ea0")
      Context = Query(imm, "917600da-f58c-4c33-98d8-3e15b390fa24")
      dxgi = Query(dev, "54ec77fa-1377-44e6-8c32-88fd5f44c84c")
      id = Guid("c37ea93a-e7aa-450d-b16f-9746cb0407f3")
      try { Check(DCompositionCreateDevice2(dxgi, nint(&id), out comp), "DCompositionCreateDevice2") }
      catch (_ EntryPointNotFoundException) {
        Check(DCompositionCreateDevice(dxgi, nint(&id), out comp), "DCompositionCreateDevice")
      }
      // Native code writes to locals here because the garbage collector can move this object.
      var made nint
      Check(cast[unmanaged[Stdcall](nint, nint, int32, *nint) -> int32](
        Method(comp, 6))(comp, hwnd, 0, &made), "CreateTargetForHwnd")
      target = made
      Check(ComApi.GetPtr(comp, 7, out visual), "CreateVisual")
      Check(ComApi.CallI32(visual, 11, 0), "SetBitmapInterpolationMode")
      Check(ComApi.CallI32(visual, 12, 1), "SetBorderMode")
      Check(ComApi.CallPtr(target, 3, visual), "SetRoot")
      fenceEvent = CreateEventW(nint(0), 0, 0, nint(0))
    } catch {
      ReleaseReference()
      rethrow
    } finally { ComApi.RelAll(dxgi, imm, dev, adapter) }
  }

  internal func Retain() WindowsCompositionDevice {
    Interlocked.Increment(ref references)
    return this
  }

  internal func IsHealthy() bool {
    lock (gate) {
      return Device != nint(0) && Context != nint(0) && comp != nint(0)
        && target != nint(0) && visual != nint(0) && ComApi.Call0(Device, 39) == 0
        && ComApi.GetI32(comp, 26, out var valid) >= 0 && valid != 0
    }
  }

  internal func Attach(sc nint) {
    Check(ComApi.CallPtr(visual, 15, sc), "SetContent")
    Check(ComApi.Call0(comp, 3), "DirectComposition Commit")
  }

  private func EnsureSwapchainLocked(w uint32, h uint32, out resized bool) bool {
    resized = false
    let create = swapchain == nint(0)
    if !create && scW == w && scH == h { return backbuffer != nint(0) && backbufferRtv != nint(0) }
    if create {
      var desc = DxgiSwapDesc(w, h, 87, 0, 1u, 0u, 0x20u, 3u, 0, 3, Opaque ? 3 : 1, 0u)
      var made nint
      if cast[unmanaged[Stdcall](nint, nint, *DxgiSwapDesc, nint, *nint) -> int32](
        Method(Factory, 24))(Factory, Device, &desc, nint(0), &made) < 0 { return false }
      swapchain = made
    } else {
      ComApi.Zero(ref backbufferRtv)
      ComApi.Zero(ref backbuffer)
      if cast[unmanaged[Stdcall](nint, uint32, uint32, uint32, int32, uint32) -> int32](
        Method(swapchain, 13))(swapchain, 3u, w, h, 87, 0u) < 0 { return false }
      resized = true
    }
    var texId = Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
    var buffer nint
    if cast[unmanaged[Stdcall](nint, uint32, *Guid, *nint) -> int32](
      Method(swapchain, 9))(swapchain, 0u, &texId, &buffer) < 0 { return false }
    backbuffer = buffer
    if ComApi.GetPtr(Device, 9, buffer, nint(0), out backbufferRtv) < 0 { return false }
    scW = w
    scH = h
    cleanBufs = 0u
    return true
  }

  private func CopySignalFlush(tex nint, l uint32, t uint32, r uint32, b uint32,
    fence nint, val uint64, ref next uint64) bool {
    var box = D3dBox(l, t, 0u, r, b, 1u)
    cast[unmanaged[Stdcall](nint, nint, uint32, uint32, uint32, uint32, nint, uint32, *D3dBox) -> void](
      Method(Context, 46))(Context, backbuffer, 0u, l, t, 0u, tex, 0u, &box)
    if CallFence(Context, 147, fence, val + 1uL) < 0 { return false }
    next = val + 1uL
    cast[unmanaged[Stdcall](nint) -> void](Method(Context, 111))(Context)
    return true
  }

  internal func Present(texture nint, activeWidth uint32, activeHeight uint32,
    capacityWidth uint32, capacityHeight uint32, damage VulkanDamageRegion, partial bool,
    vsync bool, fence nint, value uint64, out nextReady uint64) VkResult {
    nextReady = value
    lock (gate) {
      if CallFence(Context, 148, fence, value) < 0
        || !EnsureSwapchainLocked(capacityWidth, capacityHeight, out var resized) {
        return VkConstants.VK_ERROR_DEVICE_LOST
      }
      if !attached || resized || activeWidth != presW || activeHeight != presH { cleanBufs = 0u }
      let (syncInt, pureGrow) = ResolvePresentSyncInterval(attached, resized,
        presW, presH, activeWidth, activeHeight, vsync)
      let l = Math.Clamp(damage.X, 0, int32(activeWidth))
      let t = Math.Clamp(damage.Y, 0, int32(activeHeight))
      let r = Math.Clamp(damage.X + damage.Width, 0, int32(activeWidth))
      let b = Math.Clamp(damage.Y + damage.Height, 0, int32(activeHeight))
      if !noDirtyRects && attached && !resized && cleanBufs >= 3u
        && activeWidth == presW && activeHeight == presH && partial && l < r && t < b {
        if !CopySignalFlush(texture, uint32(l), uint32(t), uint32(r), uint32(b),
          fence, value, ref nextReady) { return VkConstants.VK_ERROR_DEVICE_LOST }
        var dirty = WindowsRect(l, t, r, b)
        var pp = DxgiPresParams(1u, nint(&dirty))
        let hr = cast[unmanaged[Stdcall](nint, uint32, uint32, *DxgiPresParams) -> int32](
          Method(swapchain, 22))(swapchain, syncInt, 0u, &pp)
        if hr == -2005270527 {
          noDirtyRects = true
          cleanBufs = 0u
          return VkConstants.VK_SUCCESS
        }
        return hr < 0 ? VkConstants.VK_ERROR_DEVICE_LOST : VkConstants.VK_SUCCESS
      }
      if cleanBufs < 3u && (activeWidth < capacityWidth || activeHeight < capacityHeight) {
        let zero * float32 = stackalloc[4]float32
        for i in 0 ... 4 { zero[i] = 0.0F }
        let rects * WindowsRect = stackalloc[2]WindowsRect
        var rc = 0u
        if activeWidth < capacityWidth {
          rects[int32(rc++)] = WindowsRect(int32(activeWidth), 0, int32(capacityWidth), int32(activeHeight))
        }
        if activeHeight < capacityHeight {
          rects[int32(rc++)] =
            WindowsRect(0, int32(activeHeight), int32(capacityWidth), int32(capacityHeight))
        }
        if rc != 0u {
          cast[unmanaged[Stdcall](nint, nint, *float32, *WindowsRect, uint32) -> void](
            Method(Context, 132))(Context, backbufferRtv, zero, rects, rc)
        }
      }
      if !CopySignalFlush(texture, 0u, 0u, activeWidth, activeHeight,
        fence, value, ref nextReady) { return VkConstants.VK_ERROR_DEVICE_LOST }
      if pureGrow && fenceEvent != nint(0) {
        let done = cast[unmanaged[Stdcall](nint) -> uint64](Method(fence, 8))(fence)
        let setEv = cast[unmanaged[Stdcall](nint, uint64, nint) -> int32](Method(fence, 9))
        if done < value + 1uL && setEv(fence, value + 1uL, fenceEvent) >= 0 {
          WaitForSingleObject(fenceEvent, 50u)
        }
      }
      if ComApi.CallU32U32(swapchain, 8, syncInt, 0u) < 0 { return VkConstants.VK_ERROR_DEVICE_LOST }
      if cleanBufs < 3u { cleanBufs++ }
      presW = activeWidth
      presH = activeHeight
      if !attached {
        Attach(swapchain)
        attached = true
      } else if resized { Check(ComApi.Call0(comp, 3), "DirectComposition Commit") }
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
      let cr = visual != nint(0) ? ComApi.CallPtr(visual, 15, nint(0)) : 0
      let rr = target != nint(0) ? ComApi.CallPtr(target, 3, nint(0)) : 0
      let cm = comp != nint(0) ? ComApi.Call0(comp, 3) : 0
      let wr = comp != nint(0) && verifyDetach && cm >= 0 ? ComApi.Call0(comp, 4) : 0
      if fenceEvent != nint(0) {
        WinApi.CloseHandle(fenceEvent)
        fenceEvent = nint(0)
      }
      ComApi.RelAll(backbufferRtv, backbuffer, swapchain, visual, target, comp, Context, Device, Factory)
      backbufferRtv = nint(0)
      backbuffer = nint(0)
      swapchain = nint(0)
      if verifyDetach && (cr < 0 || rr < 0 || cm < 0 || wr < 0) {
        detachFailure = "DirectComposition detach d3d=hardware-adapter hwnd=${Hwnd}"
          + " SetContent=0x${cr.ToString("x8")} SetRoot=0x${rr.ToString("x8")}"
          + " Commit=0x${cm.ToString("x8")} WaitForCommitCompletion=0x${wr.ToString("x8")}"
      }
    }
  }

  shared {
    internal func ResolvePresentSyncInterval(attached bool, swapchainResized bool,
      presentedWidth uint32, presentedHeight uint32, activeWidth uint32, activeHeight uint32,
      vsync bool) (uint32, bool) {
      let shrink = attached && !swapchainResized
        && (activeWidth < presentedWidth || activeHeight < presentedHeight)
      let grow = !attached || swapchainResized
        || (!shrink && (activeWidth > presentedWidth || activeHeight > presentedHeight))
      return (grow ? 0u : (shrink || vsync ? 1u : 0u), grow)
    }

    private func FindAdapter(factory nint, matchLuid uint64, targetMon nint, out bestLuid uint64) nint {
      bestLuid = 0uL
      let luidOff = nint.Size == 8 ? 296 : 284
      let desc * uint8 = stackalloc[312]uint8
      let outDesc * uint8 = stackalloc[96]uint8
      for i in 0 ... 64 {
        let hr = ComApi.GetPtrU32(factory, 12, uint32(i), out var cand)
        if hr == -2005270526 { break }
        if matchLuid != 0uL { Check(hr, "EnumAdapters1") }
        else if hr < 0 || cand == nint(0) { break }
        if CallDesc(cand, 10, desc) >= 0 {
          let luid = uint64(Marshal.ReadInt64(nint(desc), luidOff))
          if matchLuid != 0uL { if luid == matchLuid { return cand } }
          else if (uint32(Marshal.ReadInt32(nint(desc), luidOff + 8)) & 2u) == 0u && luid != 0uL {
            if bestLuid == 0uL { bestLuid = luid }
            if targetMon == nint(0) {
              bestLuid = luid
              Release(cand)
              return nint(0)
            }
            for oi in 0 ... 64 {
              let ohr = ComApi.GetPtrU32(cand, 7, uint32(oi), out var o)
              if ohr == -2005270526 || ohr < 0 || o == nint(0) { break }
              try {
                if CallDesc(o, 7, outDesc) >= 0 && Marshal.ReadIntPtr(nint(outDesc), 88) == targetMon {
                  bestLuid = luid
                  Release(cand)
                  return nint(0)
                }
              } finally { Release(o) }
            }
          }
        }
        Release(cand)
      }
      return nint(0)
    }

    internal func TryGetPreferredAdapterLuid(hwnd nint) uint64 {
      if !PlatOs.Win { return 0uL }
      var factory nint
      try {
        let mon = hwnd != nint(0) ? WinApi.MonitorFromWindow(hwnd, 2u) : nint(0)
        var id = Guid("50c83a1c-e072-4c48-87b0-3630fa36a6d0")
        if CreateDXGIFactory1(nint(&id), out factory) < 0 || factory == nint(0) { return 0uL }
        FindAdapter(factory, 0uL, mon, out var luid)
        return luid
      } catch (e Exception) when (e is DllNotFoundException || e is EntryPointNotFoundException) {
        return 0uL
      } finally { Release(factory) }
    }

    private func CallFence(o nint, slot int32, f nint, v uint64) int32 ->
      cast[unmanaged[Stdcall](nint, nint, uint64) -> int32](Method(o, slot))(o, f, v)
    private func CallDesc(o nint, slot int32, buf *uint8) int32 ->
      cast[unmanaged[Stdcall](nint, *uint8) -> int32](Method(o, slot))(o, buf)
    internal func Method(instance nint, index int32) nint -> ComApi.Method(instance, index)
    internal func Release(instance nint) -> ComApi.Rel(instance)
    internal func Check(result int32, operation string) {
      if result < 0 { throw ExternalException(operation + " failed: 0x" + result.ToString("x8"), result) }
    }
    internal func Query(instance nint, name string) nint {
      Check(ComApi.Query(instance, name, out var res), "QueryInterface")
      return res
    }

    @DllImport("dxgi.dll") private func CreateDXGIFactory1(id nint, out f nint) int32;
    @DllImport("d3d11.dll")
    private func D3D11CreateDevice(a nint, dt int32, sw nint, fl uint32, lv nint, lc uint32,
      sdk uint32, out d nint, out sel int32, out ctx nint) int32;
    @DllImport("dcomp.dll") private func DCompositionCreateDevice2(d nint, id nint, out c nint) int32;
    @DllImport("dcomp.dll") private func DCompositionCreateDevice(d nint, id nint, out c nint) int32;
    @DllImport("kernel32.dll") private func CreateEventW(a nint, m int32, i int32, n nint) nint;
    @DllImport("kernel32.dll") private func WaitForSingleObject(h nint, ms uint32) uint32;
  }
}
