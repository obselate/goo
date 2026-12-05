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

@StructLayout(LayoutKind.Sequential)
internal struct D3D12HeapProperties {
    var Type int32
    var CpuPageProperty int32
    var MemoryPoolPreference int32
    var CreationNodeMask uint32
    var VisibleNodeMask uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct D3D12ResourceDesc {
    var Dimension int32
    var Alignment uint64
    var Width uint64
    var Height uint32
    var DepthOrArraySize uint16
    var MipLevels uint16
    var Format uint32
    var SampleCount uint32
    var SampleQuality uint32
    var Layout int32
    var Flags uint32
}

internal unsafe partial class VulkanExternalImageProof {
    shared {
        private const D3D11WindowExtent float64 = 256.0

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

        @DllImport("d3d12.dll", EntryPoint: "D3D12CreateDevice")
        private func D3D12CreateDevice(adapter nint, minimumFeatureLevel uint32, identifier *Guid, device *nint) int32;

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

        private func CreateSharedD3D11Texture(device nint, format uint32, pixels []uint8, out texture nint,
            out resource nint) SafeFileHandle {
            var desc = D3D11Texture2DDesc{
                Width: 8u, Height: 4u, MipLevels: 1u, ArraySize: 1u, Format: format,
                SampleCount: 1u, SampleQuality: 0u, Usage: 0u,
                BindFlags: 0x28u, CPUAccessFlags: 0u, MiscFlags: 0x802u,
            }
            let createTexture2D = cast[unmanaged[Stdcall](nint, *D3D11Texture2DDesc, *D3D11SubresourceData, *nint) -> int32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(device), 5 * nint.Size)
            )
            var created nint
            var hr int32
            fixed ptrPixels *uint8 = pixels {
                var initData = D3D11SubresourceData{ SysMem: *void(ptrPixels), SysMemPitch: 32u, SysMemSlicePitch: 128u }
                hr = createTexture2D(device, &desc, &initData, &created)
            }
            texture = created
            resource = nint(0)
            Require(hr >= 0 && created != nint(0), "D3D11 CreateTexture2D failed")
            var res1Iid = Guid("30961379-4609-4a41-998e-54fe567ee0c1")
            Require(QueryCom(created, ref res1Iid, out resource) >= 0, "IDXGIResource1 QueryInterface failed")
            let createSharedHandle = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(resource), 13 * nint.Size)
            )
            var rawNtHandle nint
            Require(createSharedHandle(resource, nint(0), 0x10000000u, nint(0), &rawNtHandle) >= 0 && rawNtHandle != nint(0),
                "IDXGIResource1 CreateSharedHandle failed")
            return SafeFileHandle(rawNtHandle, true)
        }

        private func VerifyD3D11Sampling(window Window, session GpuSurfaceSession, memory SafeFileHandle, format int32,
            sync GpuSurfaceSync) {
            let flags = if format == VkConstants.VK_FORMAT_B8G8R8A8_SRGB { VkExternalConstants.ImageCreateMutableFormat }
                else { 0u }
            let query = session.QueryFormat(GpuTextureHandleKind.D3D11TextureNt, format).Status
            let imported = session.ImportVulkan(GpuVulkanTextureDescription{
                HandleKind: GpuTextureHandleKind.D3D11TextureNt, Memory: memory, Width: 8, Height: 4,
                Format: format, ImageCreateFlags: flags,
            })
            Console.WriteLine("D3D11 import format=${format}: query=${query} import=${imported.Status} ${imported.Detail}")
            Require((query == GpuSurfaceStatus.Success) == (imported.Status == GpuSurfaceStatus.Success),
                "format query and import disagree for format ${format}")
            guard let texture = imported.Texture else { return }
            using let owned = texture
            VerifySamplingAndDensity(window, session, owned, sync)
        }

        private func FlushD3D11(device nint, context nint) {
            let createQuery = cast[unmanaged[Stdcall](nint, *D3D11QueryDesc, *nint) -> int32](
                Marshal.ReadIntPtr(Marshal.ReadIntPtr(device), 24 * nint.Size)
            )
            var description = D3D11QueryDesc{ Query: 0u, MiscFlags: 0u }
            var query nint
            Require(createQuery(device, &description, &query) >= 0 && query != nint(0), "D3D11 CreateQuery failed")
            try {
                let endQuery = cast[unmanaged[Stdcall](nint, nint) -> void](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(context), 28 * nint.Size)
                )
                let getData = cast[unmanaged[Stdcall](nint, nint, *void, uint32, uint32) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(context), 29 * nint.Size)
                )
                let flush = cast[unmanaged[Stdcall](nint) -> void](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(context), 111 * nint.Size)
                )
                endQuery(context, query)
                flush(context)
                let deadline = Environment.TickCount64 + TimeoutMilliseconds
                var completed int32
                while Environment.TickCount64 < deadline {
                    if getData(context, query, *void(&completed), 4u, 0u) == 0 && completed != 0 { break }
                    Thread.Yield()
                }
                Require(completed != 0, "D3D11 event query did not complete")
            } finally {
                ReleaseCom(query)
            }
        }

        private func VerifyOpaqueWin32(window Window, session GpuSurfaceSession) {
            guard let target = WindowReadbackTestFixture.CaptureTarget(window) else {
                throw InvalidOperationException("OpaqueWin32 proof target is unavailable")
            }
            for srgb in []bool{false, true} {
                let format = if srgb { VkConstants.VK_FORMAT_R8G8B8A8_SRGB } else { VkConstants.VK_FORMAT_R8G8B8A8_UNORM }
                let query = session.QueryFormat(GpuTextureHandleKind.OpaqueWin32, format).Status
                if query != GpuSurfaceStatus.Success {
                    Console.WriteLine("OpaqueWin32 import format=${format}: ${query}")
                    continue
                }
                using let producer = target.CreateExternalProducerForProof(false, premultiplied: true, srgb: srgb)
                producer.Complete()
                let imported = session.ImportVulkan(producer.Description(session))
                Require(imported.Status == GpuSurfaceStatus.Success, "OpaqueWin32 import failed: " + imported.Detail)
                using let texture = imported.Texture!!
                VerifySamplingAndDensity(window, session, texture, producer.Ready())
                Require(producer.OriginalHandleOpen, "OpaqueWin32 import closed the producer memory handle")
                Console.WriteLine("OpaqueWin32 import format=${format}: passed")
            }
        }

        private func VerifyD3D12(window Window, session GpuSurfaceSession, adapter nint, d3d11Device nint,
            d3d11Context nint, pixels []uint8) {
            var device nint
            var deviceIid = Guid("189819f1-1db6-4b57-be54-1821339b85f7")
            if D3D12CreateDevice(adapter, 0xb000u, &deviceIid, &device) < 0 || device == nint(0) {
                Console.WriteLine("D3D12 resource import: Unsupported (D3D12CreateDevice failed)")
                return
            }
            var device1 nint
            try {
                var device1Iid = Guid("a04bfb29-08ef-43d6-a49c-a9bdbdcbe686")
                Require(QueryCom(d3d11Device, ref device1Iid, out device1) >= 0, "ID3D11Device1 QueryInterface failed")
                for srgb in []bool{false, true} {
                    VerifyD3D12Resource(window, session, device, device1, d3d11Device, d3d11Context, pixels, srgb)
                }
            } finally {
                ReleaseCom(device1)
                ReleaseCom(device)
            }
        }

        private func VerifyD3D12Resource(window Window, session GpuSurfaceSession, device nint, d3d11Device1 nint,
            d3d11Device nint, d3d11Context nint, pixels []uint8, srgb bool) {
            let format = if srgb { VkConstants.VK_FORMAT_B8G8R8A8_SRGB } else { VkConstants.VK_FORMAT_B8G8R8A8_UNORM }
            let query = session.QueryFormat(GpuTextureHandleKind.D3D12Resource, format).Status
            if query != GpuSurfaceStatus.Success {
                Console.WriteLine("D3D12 resource import format=${format}: ${query}")
                return
            }
            var heap = D3D12HeapProperties{ Type: 1 }
            var description = D3D12ResourceDesc{
                Dimension: 3, Width: 8uL, Height: 4u, DepthOrArraySize: uint16(1), MipLevels: uint16(1),
                Format: if srgb { 91u } else { 87u }, SampleCount: 1u, Flags: 0x21u,
            }
            var resource nint
            var shared nint
            var resourceIid = Guid("696442be-a72e-4059-bc79-5b5c98040fad")
            var textureIid = Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c")
            try {
                let createResource = cast[unmanaged[Stdcall](nint, *D3D12HeapProperties, uint32, *D3D12ResourceDesc, uint32, nint, *Guid, *nint) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(device), 27 * nint.Size)
                )
                let created = createResource(device, &heap, 0x1u, &description, 0u, nint(0), &resourceIid, &resource)
                Require(created >= 0 && resource != nint(0), "D3D12 CreateCommittedResource failed: ${created}")
                let createSharedHandle = cast[unmanaged[Stdcall](nint, nint, nint, uint32, nint, *nint) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(device), 31 * nint.Size)
                )
                var rawHandle nint
                Require(createSharedHandle(device, resource, nint(0), 0x10000000u, nint(0), &rawHandle) >= 0 && rawHandle != nint(0),
                    "D3D12 CreateSharedHandle failed")
                using let handle = SafeFileHandle(rawHandle, true)
                let openShared = cast[unmanaged[Stdcall](nint, nint, *Guid, *nint) -> int32](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3d11Device1), 48 * nint.Size)
                )
                let opened = openShared(d3d11Device1, rawHandle, &textureIid, &shared)
                Require(opened >= 0 && shared != nint(0), "D3D11 OpenSharedResource1 on the D3D12 resource failed: ${opened}")
                let update = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *void, uint32, uint32) -> void](
                    Marshal.ReadIntPtr(Marshal.ReadIntPtr(d3d11Context), 48 * nint.Size)
                )
                fixed data *uint8 = pixels {
                    update(d3d11Context, shared, 0u, nint(0), *void(data), 32u, 128u)
                }
                FlushD3D11(d3d11Device, d3d11Context)
                let imported = session.ImportVulkan(GpuVulkanTextureDescription{
                    HandleKind: GpuTextureHandleKind.D3D12Resource, Memory: handle, Width: 8, Height: 4, Format: format,
                    ImageCreateFlags: if srgb { VkExternalConstants.ImageCreateMutableFormat } else { 0u },
                })
                Require(imported.Status == GpuSurfaceStatus.Success, "D3D12 resource import failed: " + imported.Detail)
                using let texture = imported.Texture!!
                VerifySamplingAndDensity(window, session, texture, GpuSurfaceSync.AlreadyComplete(VkConstants.VK_IMAGE_LAYOUT_GENERAL))
                Console.WriteLine("D3D12 resource import format=${format}: passed")
            } finally {
                ReleaseCom(shared)
                ReleaseCom(resource)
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
            let root = VulkanExternalProofCell{ Extent: D3D11WindowExtent }
            let window = Window{ Title: "D3D11 external image proof", Size: LayoutSize(D3D11WindowExtent, D3D11WindowExtent),
                VSync: false, Root: root }
            var adapter nint
            var d3dDevice nint
            var d3dContext nint
            var texture nint
            var dxgiResource nint
            var halfTexture nint
            var halfResource nint
            var srgbTexture nint
            var srgbResource nint
            var d3dDevice5 nint
            var d3dContext4 nint
            var d3dFence nint
            var query nint
            try {
                window.Open()
                WindowReadbackTestFixture.ForceRender(window, 0.0)
                let opened = window.CreateGpuSurfaceSession()
                if opened.Status == GpuSurfaceStatus.Unsupported {
                    Console.WriteLine("D3D11 external image import: Unsupported (external memory extension)")
                    return false
                }
                Require(opened.Status == GpuSurfaceStatus.Success, "D3D11 session did not open")
                using let session = opened.Session!!
                if session.AdapterLuid.IsEmpty
                    || (session.Runtime.Runtime.Dispatch.ExternalMemoryKinds & VkExternalConstants.D3D11Texture) == 0u {
                    Console.WriteLine("D3D11 external image import: Unsupported (driver does not expose D3D11 NT texture import)")
                    return false
                }
                adapter = FindAdapterByLuid(session.AdapterLuid)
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
                using let ntHandle = CreateSharedD3D11Texture(d3dDevice, 87u, pixels, out texture, out dxgiResource)
                let half = [128]uint8
                for index in 0 ... 32 {
                    half[index * 4 + (if index % 8 < 4 { 2 } else { 1 })] = uint8(128)
                    half[index * 4 + 3] = uint8(128)
                }
                using let halfHandle = CreateSharedD3D11Texture(d3dDevice, 87u, half, out halfTexture, out halfResource)
                using let srgbHandle = CreateSharedD3D11Texture(d3dDevice, 91u, half, out srgbTexture, out srgbResource)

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

                let imported = session.ImportVulkan(GpuVulkanTextureDescription{
                    HandleKind: GpuTextureHandleKind.D3D11TextureNt,
                    Memory: ntHandle,
                    Width: 8,
                    Height: 4,
                    Format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
                })
                Require(imported.Status == GpuSurfaceStatus.Success, "D3D11 minimal import failed: " + imported.Detail)
                using let texture = imported.Texture!!
                let frame = GpuSurfaceFrame{
                    Width: 8, Height: 4, Orientation: 1,
                    AlphaMode: GpuSurfaceAlphaMode.Opaque,
                }
                let sync = if useFenceSync {
                    GpuSurfaceSync{
                        Kind: GpuSurfaceSyncKind.D3D12Fence, Handle: fenceHandle, Timeline: true, Value: 1uL,
                        ImageLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL, QueueFamily: VkExternalConstants.QueueFamilyExternal,
                    }
                } else {
                    GpuSurfaceSync{
                        Kind: GpuSurfaceSyncKind.AlreadyComplete,
                        ImageLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL, QueueFamily: VkExternalConstants.QueueFamilyExternal,
                    }
                }
                var released = 0
                Require(session.Publish(texture, frame, sync, (res GpuSurfaceFrameRelease) -> {
                    released++
                    Require(res.Status == GpuSurfaceFrameStatus.Released, "D3D11 frame was not released")
                }) == GpuSurfaceStatus.Success, "D3D11 publish failed")

                root.Session = session
                root.Rebuild()
                WaitReady(window, session)
                let capture = Capture(window)
                VerifyPixel(capture, 1u, 1u, 255, 0, 0)
                VerifyPixel(capture, 7u, 1u, 0, 255, 0)
                VerifyPixel(capture, 1u, 7u, 0, 0, 255)
                VerifyPixel(capture, 7u, 7u, 255, 255, 0)
                session.Clear()
                PumpUntil(window, () -> released == 1)
                root.Session = nil
                root.Rebuild()
                VerifyCaptureWhileRetiring(window, root, session, texture, sync)
                VerifyD3D11Sampling(window, session, halfHandle, VkConstants.VK_FORMAT_B8G8R8A8_UNORM, sync)
                VerifyD3D11Sampling(window, session, srgbHandle, VkConstants.VK_FORMAT_B8G8R8A8_SRGB, sync)
                VerifyOpaqueWin32(window, session)
                VerifyD3D12(window, session, adapter, d3dDevice, d3dContext, half)
                return true
            } finally {
                ReleaseCom(srgbResource)
                ReleaseCom(srgbTexture)
                ReleaseCom(halfResource)
                ReleaseCom(halfTexture)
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
