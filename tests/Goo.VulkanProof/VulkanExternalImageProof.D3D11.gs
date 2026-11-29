package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Runtime.InteropServices
import System.Threading

@StructLayout(LayoutKind.Sequential)
internal struct D3D11Texture2DDesc {
    var Width uint32
    var Height uint32
    var MipLevels uint32
    var ArraySize uint32
    var Format uint32
    var SampleCount uint32
    var SampleQuality uint32
    var Usage uint32
    var BindFlags uint32
    var CPUAccessFlags uint32
    var MiscFlags uint32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct D3D11SubresourceData {
    var SysMem *void
    var SysMemPitch uint32
    var SysMemSlicePitch uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct D3D11QueryDesc {
    var Query uint32
    var MiscFlags uint32
}

internal unsafe partial class VulkanExternalImageProof {
    shared {
        private func ReleaseCom(value nint) {
            if value == nint(0) { return }
            let release = cast[unmanaged[Stdcall](nint) -> uint32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(value), 2 * nint.Size)
            )
            release(value)
        }

        private func QueryCom(value nint, ref iid Guid, out target nint) int32 {
            let qi = cast[unmanaged[Stdcall](nint, *Guid, *nint) -> int32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(value), 0)
            )
            var localIid = iid
            var result nint
            let hr = qi(value, &localIid, &result)
            target = result
            return hr
        }

        @DllImport("dxgi.dll", EntryPoint: "CreateDXGIFactory1")
        private func CreateDxgiFactory1(identifier *Guid, factory *nint) int32;

        @DllImport("d3d11.dll", EntryPoint: "D3D11CreateDevice")
        private func D3D11CreateDevice(
            adapter nint,
            driverType int32,
            software nint,
            flags uint32,
            featureLevels *uint32,
            featureLevelCount uint32,
            sdkVersion uint32,
            device *nint,
            featureLevel *uint32,
            immediateContext *nint
        ) int32;

        private func FindAdapterByLuid(luid ReadOnlyMemory[uint8]) nint {
            var factory nint
            var factoryIid = Guid("770aae78-f26f-4dba-a829-253c83d1b387")
            if CreateDxgiFactory1(&factoryIid, &factory) < 0 { return nint(0) }
            try {
                let enumerate = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(factory), 12 * nint.Size)
                )
                let descBuf *uint8 = stackalloc[320]uint8
                for index in 0 ... 64 {
                    var adapter nint
                    if enumerate(factory, uint32(index), &adapter) < 0 { break }
                    let describe = cast[unmanaged[Stdcall](nint, *uint8) -> int32](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(adapter), 10 * nint.Size)
                    )
                    if describe(adapter, descBuf) >= 0 {
                        let span = ReadOnlySpan[uint8](descBuf + 296, 8)
                        if span.SequenceEqual(luid.Span) { return adapter }
                    }
                    ReleaseCom(adapter)
                }
                return nint(0)
            } finally {
                ReleaseCom(factory)
            }
        }

        internal func RunD3D11() {
            if !OperatingSystem.IsWindows() {
                Console.WriteLine("D3D11 external image import: Unsupported (Windows D3D11 producer proof)")
                return
            }
            let previous = Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS")
            let originalError = Console.Error
            using let capturedError = System.IO.StringWriter()
            Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", "1")
            Console.SetError(capturedError)
            try {
                if !VerifyD3D11Lifecycle() { return }
            } catch (error Exception) {
                originalError.Write(capturedError.ToString())
                throw error
            } finally {
                Console.SetError(originalError)
                Environment.SetEnvironmentVariable("GOO_VK_DIAGNOSTICS", previous)
            }
            let diagnostics = capturedError.ToString()
            for line in diagnostics.Split('\n') {
                if !line.Contains("\"validationErrorCount\":") { continue }
                using let json = System.Text.Json.JsonDocument.Parse(line)
                Require(json.RootElement.GetProperty("validationErrorCount").GetUInt64() == 0uL,
                    "Vulkan validation rejected the D3D11 lifecycle: " + diagnostics)
            }
            Console.WriteLine("D3D11 external image import: passed (LUID match, shared NT handle, readback, release)")
        }

        private func VerifyD3D11Lifecycle() bool {
            let root = VulkanExternalProofCell{}
            let window = Window{ Title: "D3D11 external image proof", Size: LayoutSize(64, 64), VSync: false, Root: root }
            var adapter nint
            var d3dDevice nint
            var d3dContext nint
            var texture nint
            var dxgiResource nint
            var d3dDevice5 nint
            var d3dContext4 nint
            var d3dFence nint
            var query nint
            try {
                window.Open()
                WindowReadbackTestFixture.ForceRender(window, 0.0)
                let opened = ExternalImageSession.Open(window)
                if opened.Status == ExternalImageStatus.Unsupported {
                    Console.WriteLine("D3D11 external image import: Unsupported (external memory extension)")
                    return false
                }
                Require(opened.Status == ExternalImageStatus.Success, "D3D11 session did not open")
                using let session = opened.Session!!
                if session.WindowsDevice == nil
                    || (session.Runtime.Runtime.Dispatch.ExternalMemoryKinds & VkExternalConstants.D3D11Texture) == 0u {
                    Console.WriteLine("D3D11 external image import: Unsupported (driver does not expose D3D11 NT texture import)")
                    return false
                }
                adapter = FindAdapterByLuid(session.WindowsDevice!!.Luid)
                if adapter == nint(0) {
                    Console.WriteLine("D3D11 external image import: Unsupported (no matching DXGI adapter for LUID)")
                    return false
                }
                let levels = []uint32{ 0xb100u, 0xb000u }
                var selectedLevel uint32
                var hr int32
                fixed ptrLevels *uint32 = levels {
                    hr = D3D11CreateDevice(adapter, 0, nint(0), 0x20u, ptrLevels, 2u, 7u, &d3dDevice, &selectedLevel, &d3dContext)
                }
                Require(hr >= 0 && d3dDevice != nint(0) && d3dContext != nint(0), "D3D11CreateDevice failed")

                let pixels = [128]uint8
                for y in 0 ... 4 {
                    for x in 0 ... 8 {
                        let off = (y * 8 + x) * 4
                        let blue = if y >= 2 && x < 4 { uint8(255) } else { uint8(0) }
                        let green = if x >= 4 { uint8(255) } else { uint8(0) }
                        let red = if (y < 2 && x < 4) || (y >= 2 && x >= 4) { uint8(255) } else { uint8(0) }
                        pixels[off] = blue
                        pixels[off + 1] = green
                        pixels[off + 2] = red
                        pixels[off + 3] = uint8(255)
                    }
                }
                var desc = D3D11Texture2DDesc{
                    Width: 8u, Height: 4u, MipLevels: 1u, ArraySize: 1u, Format: 87u,
                    SampleCount: 1u, SampleQuality: 0u, Usage: 0u,
                    BindFlags: 0x28u, CPUAccessFlags: 0u, MiscFlags: 0x802u,
                }
                let createTexture2D = cast[unmanaged[Stdcall](nint, *D3D11Texture2DDesc, *D3D11SubresourceData, *nint) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dDevice), 5 * nint.Size)
                )
                fixed ptrPixels *uint8 = pixels {
                    var initData = D3D11SubresourceData{ SysMem: *void(ptrPixels), SysMemPitch: 32u, SysMemSlicePitch: 128u }
                    hr = createTexture2D(d3dDevice, &desc, &initData, &texture)
                }
                Require(hr >= 0 && texture != nint(0), "D3D11 CreateTexture2D failed")

                var res1Iid = Guid("30961379-4609-4a41-998e-54fe567ee0c1")
                Require(QueryCom(texture, ref res1Iid, out dxgiResource) >= 0, "IDXGIResource1 QueryInterface failed")
                let createSharedHandle = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(dxgiResource), 13 * nint.Size)
                )
                var rawNtHandle nint
                Require(createSharedHandle(dxgiResource, nint(0), 0x10000000u, nint(0), &rawNtHandle) >= 0 && rawNtHandle != nint(0),
                    "IDXGIResource1 CreateSharedHandle failed")
                using let ntHandle = SafeFileHandle(rawNtHandle, true)

                var useFenceSync = (session.Runtime.Runtime.Dispatch.ExternalSemaphoreKinds & VkExternalConstants.SemaphoreD3D12Fence) != 0u
                var rawFenceHandle nint
                if useFenceSync {
                    var dev5Iid = Guid("8ffde202-a0e7-45df-9e01-e837801b5ea0")
                    var ctx4Iid = Guid("917600da-f58c-4c33-98d8-3e15b390fa24")
                    var fenceIid = Guid("affde9d1-1df7-4bb7-8a34-0f46251dab80")
                    if QueryCom(d3dDevice, ref dev5Iid, out d3dDevice5) >= 0 && QueryCom(d3dContext, ref ctx4Iid, out d3dContext4) >= 0 {
                        let createFence = cast[unmanaged[Stdcall](nint, uint64, uint32, *Guid, *nint) -> int32](
                            Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dDevice5), 68 * nint.Size)
                        )
                        if createFence(d3dDevice5, 0uL, 0x2u, &fenceIid, &d3dFence) >= 0 && d3dFence != nint(0) {
                            let shareFence = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](
                                Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dFence), 7 * nint.Size)
                            )
                            if shareFence(d3dFence, nint(0), 0x10000000u, nint(0), &rawFenceHandle) < 0 {
                                rawFenceHandle = nint(0)
                            }
                        }
                    }
                    if rawFenceHandle == nint(0) { useFenceSync = false }
                }

                using let fenceHandle = if rawFenceHandle != nint(0) { SafeFileHandle(rawFenceHandle, true) } else { default(SafeFileHandle?) }
                if useFenceSync {
                    let signal = cast[unmanaged[Stdcall](nint, nint, uint64) -> int32](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dContext4), 147 * nint.Size)
                    )
                    Require(signal(d3dContext4, d3dFence, 1uL) >= 0, "ID3D11DeviceContext4 Signal failed")
                    let flush = cast[unmanaged[Stdcall](nint) -> void](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dContext), 111 * nint.Size)
                    )
                    flush(d3dContext)
                } else {
                    let createQuery = cast[unmanaged[Stdcall](nint, *D3D11QueryDesc, *nint) -> int32](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dDevice), 24 * nint.Size)
                    )
                    var qdesc = D3D11QueryDesc{ Query: 0u, MiscFlags: 0u }
                    Require(createQuery(d3dDevice, &qdesc, &query) >= 0 && query != nint(0), "D3D11 CreateQuery failed")
                    let endQuery = cast[unmanaged[Stdcall](nint, nint) -> void](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dContext), 28 * nint.Size)
                    )
                    let getData = cast[unmanaged[Stdcall](nint, nint, *void, uint32, uint32) -> int32](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dContext), 29 * nint.Size)
                    )
                    let flush = cast[unmanaged[Stdcall](nint) -> void](
                        Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3dContext), 111 * nint.Size)
                    )
                    endQuery(d3dContext, query)
                    flush(d3dContext)
                    let deadline = Environment.TickCount64 + TimeoutMilliseconds
                    var completed int32
                    while Environment.TickCount64 < deadline {
                        if getData(d3dContext, query, *void(&completed), 4u, 0u) == 0 && completed != 0 { break }
                        Thread.Yield()
                    }
                    Require(completed != 0, "D3D11 event query did not complete")
                }

                let imported = session.ImportVulkan(VulkanExternalImageDescription{
                    HandleKind: ExternalImageHandleKind.D3D11TextureNt,
                    Memory: ntHandle,
                    Width: 8,
                    Height: 4,
                    Format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
                })
                Require(imported.Status == ExternalImageStatus.Success, "D3D11 minimal import failed: " + imported.Detail)
                using let image = imported.Image!!
                using let source = session.CreateSource()
                let frame = ExternalFrameDescription{
                    Width: 8, Height: 4, Orientation: 1,
                    AlphaMode: ExternalImageAlphaMode.Opaque, ColorEncoding: ExternalImageColorEncoding.Srgb,
                }
                let sync = if useFenceSync {
                    ExternalImageSync{
                        Kind: ExternalImageSyncKind.D3D12Fence, Handle: fenceHandle, Timeline: true, Value: 1uL,
                        ImageLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL, QueueFamily: VkExternalConstants.QueueFamilyExternal,
                    }
                } else {
                    ExternalImageSync{
                        Kind: ExternalImageSyncKind.AlreadyComplete,
                        ImageLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL, QueueFamily: VkExternalConstants.QueueFamilyExternal,
                    }
                }
                var released = 0
                Require(source.Publish(image, frame, sync, (res ExternalFrameResult) -> {
                    released++
                    Require(res.Status == ExternalFrameStatus.Released, "D3D11 frame was not released")
                }) == ExternalImageStatus.Success, "D3D11 publish failed")

                root.Source = source
                root.Rebuild()
                WaitReady(window, source)
                let capture = Capture(window)
                VerifyPixel(capture, 1u, 1u, 255, 0, 0)
                VerifyPixel(capture, 7u, 1u, 0, 255, 0)
                VerifyPixel(capture, 1u, 7u, 0, 0, 255)
                VerifyPixel(capture, 7u, 7u, 255, 255, 0)
                source.Dispose()
                PumpUntil(window, () -> released == 1)
                return true
            } finally {
                ReleaseCom(query)
                ReleaseCom(d3dFence)
                ReleaseCom(d3dContext4)
                ReleaseCom(d3dDevice5)
                ReleaseCom(dxgiResource)
                ReleaseCom(texture)
                ReleaseCom(d3dContext)
                ReleaseCom(d3dDevice)
                ReleaseCom(adapter)
                if window.IsOpen {
                    window.RequestClose()
                    WindowReadbackTestFixture.ForceRender(window, 0.0)
                }
            }
        }
    }
}
