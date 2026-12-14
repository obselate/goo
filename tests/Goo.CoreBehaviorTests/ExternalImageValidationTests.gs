import Goo
import Goo.Embedding
import System
import System.Runtime.InteropServices
import Xunit

internal sealed class DummySafeHandle : SafeHandle {
    internal init(value nint = nint(1)) : base(nint(-1), true) { SetHandle(value) }
    public override prop IsInvalid bool { get -> handle == nint(-1) }
    protected override func ReleaseHandle() bool -> true
}

class ExternalImageValidationTests {
    @Fact
    func OpenSessionValidatesOpaqueAndNonOpaqueDescriptionsAndPlatformStubs() -> UiTestThread.Run(() -> {
        let window = Window{ Title: "GpuSurface validation", Size: LayoutSize(64, 64), VSync: false }
        try {
            window.Open()
            let opened = GpuSurfaceSession.OpenResult(window)
            if opened.Status == GpuSurfaceStatus.Unsupported { return }
            Assert.Equal(GpuSurfaceStatus.Success, opened.Status)
            using let session = opened.Session!!
            using let handle = DummySafeHandle()

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkanResult(GpuVulkanTextureDescription{
                    HandleKind: GpuTextureHandleKind.OpaqueFd,
                    Memory: handle,
                    Width: 8,
                    Height: 8,
                    Format: 37,
                    ImageUsage: 16,
                })
            })

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkanResult(GpuVulkanTextureDescription{
                    HandleKind: GpuTextureHandleKind.OpaqueWin32,
                    Memory: handle,
                    Width: 8,
                    Height: 8,
                    Format: 37,
                    AllocationSize: 256L,
                    ImageUsage: 16,
                })
            })

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkanResult(GpuVulkanTextureDescription{
                    HandleKind: GpuTextureHandleKind.D3D11TextureNt,
                    Memory: handle,
                    DeviceUuid: ReadOnlyMemory[uint8]([4]uint8),
                    Width: 8,
                    Height: 8,
                    Format: 87,
                })
            })

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkanResult(GpuVulkanTextureDescription{
                    HandleKind: GpuTextureHandleKind.DmaBuf,
                    Memory: handle,
                    DriverUuid: ReadOnlyMemory[uint8]([4]uint8),
                    Width: 8,
                    Height: 8,
                    Format: 37,
                })
            })

            let mismatchedUuid = [16]uint8
            mismatchedUuid[0] = uint8(session.DeviceUuid.Span[0] ^ uint8(0xFF))
            let wrongDeviceDesc = GpuVulkanTextureDescription{
                HandleKind: GpuTextureHandleKind.DmaBuf,
                Memory: handle,
                DeviceUuid: ReadOnlyMemory[uint8](mismatchedUuid),
                Width: 8,
                Height: 8,
                Format: 37,
            }
            let wrongDevice = session.ImportVulkanResult(wrongDeviceDesc)
            Assert.Equal(GpuSurfaceStatus.WrongDevice, wrongDevice.Status)
            Assert.Null(session.ImportVulkan(wrongDeviceDesc))

            if !OperatingSystem.IsAndroid() {
                Assert.Equal(GpuSurfaceStatus.Unsupported, session.ImportAndroidHardwareBufferResult(nint(0)).Status)
                Assert.Equal(GpuSurfaceStatus.Unsupported, session.ImportAndroidHardwareBufferResult(nint(1)).Status)
                Assert.Null(session.ImportAndroidHardwareBuffer(nint(0)))
            }
        } finally {
            if window.IsOpen { window.Close() }
        }
    })
}
