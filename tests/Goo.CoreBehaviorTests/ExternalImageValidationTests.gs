import Goo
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
    func OpenSessionValidatesOpaqueAndNonOpaqueDescriptionsAndPlatformStubs() {
        let window = Window{ Title: "External image validation", Size: LayoutSize(64, 64), VSync: false }
        try {
            window.Open()
            let opened = ExternalImageSession.Open(window)
            if opened.Status == ExternalImageStatus.Unsupported { return }
            Assert.Equal(ExternalImageStatus.Success, opened.Status)
            using let session = opened.Session!!
            using let handle = DummySafeHandle()

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkan(VulkanExternalImageDescription{
                    HandleKind: ExternalImageHandleKind.OpaqueFd,
                    Memory: handle,
                    Width: 8,
                    Height: 8,
                    Format: 37,
                    ImageUsage: 16u,
                })
            })

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkan(VulkanExternalImageDescription{
                    HandleKind: ExternalImageHandleKind.OpaqueWin32,
                    Memory: handle,
                    Width: 8,
                    Height: 8,
                    Format: 37,
                    AllocationSize: 256uL,
                    ImageUsage: 16u,
                })
            })

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkan(VulkanExternalImageDescription{
                    HandleKind: ExternalImageHandleKind.D3D11TextureNt,
                    Memory: handle,
                    DeviceUuid: ReadOnlyMemory[uint8]([4]uint8),
                    Width: 8,
                    Height: 8,
                    Format: 87,
                })
            })

            Assert.Throws[ArgumentException](() -> {
                session.ImportVulkan(VulkanExternalImageDescription{
                    HandleKind: ExternalImageHandleKind.DmaBuf,
                    Memory: handle,
                    DriverUuid: ReadOnlyMemory[uint8]([4]uint8),
                    Width: 8,
                    Height: 8,
                    Format: 37,
                })
            })

            let mismatchedUuid = [16]uint8
            mismatchedUuid[0] = uint8(session.DeviceUuid.Span[0] ^ uint8(0xFF))
            let wrongDevice = session.ImportVulkan(VulkanExternalImageDescription{
                HandleKind: ExternalImageHandleKind.DmaBuf,
                Memory: handle,
                DeviceUuid: ReadOnlyMemory[uint8](mismatchedUuid),
                Width: 8,
                Height: 8,
                Format: 37,
            })
            Assert.Equal(ExternalImageStatus.WrongDevice, wrongDevice.Status)

            if !OperatingSystem.IsAndroid() {
                Assert.Equal(ExternalImageStatus.Unsupported, session.ImportAndroidHardwareBuffer(nint(0)).Status)
                Assert.Equal(ExternalImageStatus.Unsupported, session.ImportAndroidHardwareBuffer(nint(1)).Status)
            }
        } finally {
            if window.IsOpen { window.RequestClose() }
        }
    }
}
