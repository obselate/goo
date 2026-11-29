package GooAndroidSmoke

import Goo
import System
import System.Runtime.InteropServices
import System.Threading

@StructLayout(LayoutKind.Sequential)
internal struct AndroidHardwareBufferSmokeDesc {
    var width uint32
    var height uint32
    var layers uint32
    var format uint32
    var usage uint64
    var stride uint32
    var rfu0 uint32
    var rfu1 uint64
}

internal class AndroidExternalCell : Cell {
    internal var Source ImageSourceProvider?

    override func Build() Blob -> if let source = Source {
        Container{
            Width: 64,
            Height: 64,
            Children: [1]Blob{ Image{ Source: source, Width: 64, Height: 64, Fit: ImageFit.Fill } },
        }
    } else {
        Container{ Width: 64, Height: 64 }
    }
}

/// Verifies zero-copy AHardwareBuffer import and rendering through ExternalImageSession on Android.
public class AndroidExternalImageSmoke {
    shared {
        @DllImport("android", EntryPoint: "AHardwareBuffer_allocate")
        private func AllocateBuffer(ref desc AndroidHardwareBufferSmokeDesc, out buffer nint) int32;

        @DllImport("android", EntryPoint: "AHardwareBuffer_lock")
        private func LockBuffer(buffer nint, usage uint64, fence int32, rect nint, out address nint) int32;

        @DllImport("android", EntryPoint: "AHardwareBuffer_unlock")
        private func UnlockBuffer(buffer nint, fence nint) int32;

        @DllImport("android", EntryPoint: "AHardwareBuffer_release")
        private func ReleaseBuffer(buffer nint);

        /// Imports a synthetic AHardwareBuffer on Android when the device supports it and verifies sampled readback.
        public func Verify(window Window) {
            if !OperatingSystem.IsAndroid() { return }
            let opened = ExternalImageSession.Open(window)
            if opened.Status == ExternalImageStatus.Unsupported { return }
            if opened.Status != ExternalImageStatus.Success {
                throw InvalidOperationException("Android ExternalImageSession.Open failed: " + opened.Status.ToString())
            }
            using let session = opened.Session!!
            var desc = AndroidHardwareBufferSmokeDesc{
                width: 8u,
                height: 4u,
                layers: 1u,
                format: 1u,
                usage: (3uL << 4) | (1uL << 8),
            }
            var buffer nint
            if AllocateBuffer(ref desc, out buffer) != 0 || buffer == nint(0) {
                throw InvalidOperationException("AHardwareBuffer_allocate failed")
            }
            try {
                let imported = session.ImportAndroidHardwareBuffer(buffer)
                if imported.Status == ExternalImageStatus.Unsupported { return }
                if imported.Status != ExternalImageStatus.Success {
                    throw InvalidOperationException("ImportAndroidHardwareBuffer failed: " + imported.Detail)
                }
                using let image = imported.Image!!
                var locked nint
                if LockBuffer(buffer, 3uL << 4, -1, nint(0), out locked) != 0 || locked == nint(0) {
                    throw InvalidOperationException("AHardwareBuffer_lock failed")
                }
                let strideBytes = int32(if desc.stride > 0u { desc.stride } else { 8u }) * 4
                for y in 0 ... 4 {
                    for x in 0 ... 8 {
                        let off = y * strideBytes + x * 4
                        Marshal.WriteByte(locked, off, if (y < 2 && x < 4) || (y >= 2 && x >= 4) { uint8(255) } else { uint8(0) })
                        Marshal.WriteByte(locked, off + 1, if x >= 4 { uint8(255) } else { uint8(0) })
                        Marshal.WriteByte(locked, off + 2, if y >= 2 && x < 4 { uint8(255) } else { uint8(0) })
                        Marshal.WriteByte(locked, off + 3, uint8(255))
                    }
                }
                if UnlockBuffer(buffer, nint(0)) != 0 {
                    throw InvalidOperationException("AHardwareBuffer_unlock failed")
                }
                using let source = session.CreateSource()
                var released = 0
                let pub = source.Publish(
                    image,
                    ExternalFrameDescription{
                        Width: 8,
                        Height: 4,
                        Orientation: 1,
                        AlphaMode: ExternalImageAlphaMode.Opaque,
                        ColorEncoding: ExternalImageColorEncoding.Srgb,
                    },
                    ExternalImageSync{
                        Kind: ExternalImageSyncKind.AlreadyComplete,
                        ImageLayout: 1,
                        QueueFamily: 0xFFFFFFFDu,
                    },
                    (result ExternalFrameResult) -> {
                        if result.Status == ExternalFrameStatus.Released { released++ }
                    }
                )
                if pub != ExternalImageStatus.Success {
                    throw InvalidOperationException("Android external image publish failed: " + pub.ToString())
                }
                let ready = () -> {
                    using let lease = source.Acquire()
                    return !lease.IsFailed
                }
                let deadline = Environment.TickCount64 + 5000L
                while !ready() && Environment.TickCount64 < deadline {
                    window.Pump(0.0)
                    Thread.Yield()
                }
                if !ready() { throw InvalidOperationException("Android external image did not become ready") }
                let offscreenResult = window.CreateOffscreenSession()
                if offscreenResult.Status != OffscreenRenderStatus.Success || offscreenResult.Session == nil {
                    throw InvalidOperationException("Android offscreen session unavailable: " + offscreenResult.Status.ToString())
                }
                using let offscreen = offscreenResult.Session!!
                let render = offscreen.RenderAsync(
                    AndroidExternalCell{ Source: source },
                    OffscreenRenderOptions(LayoutSize(64, 64), 64u, 64u, Color.Black, 134217728L),
                    CancellationToken.None
                )
                while !render.IsCompleted && Environment.TickCount64 < deadline {
                    offscreen.Service()
                    window.Pump(0.0)
                    Thread.Yield()
                }
                let output = render.GetAwaiter().GetResult()
                if output.Status != OffscreenRenderStatus.Success || output.Capture == nil {
                    throw InvalidOperationException("Android external image offscreen render failed: " + output.Status.ToString())
                }
                let capture = output.Capture!!
                let sample = (sampleX uint32, sampleY uint32, expectedR int32, expectedG int32, expectedB int32) -> {
                    let offset = int32((capture.Height * sampleY / 8u * capture.Width + capture.Width * sampleX / 8u) * 4u)
                    if Math.Abs(int32(capture.Pixels[offset]) - expectedR) > 4
                        || Math.Abs(int32(capture.Pixels[offset + 1]) - expectedG) > 4
                        || Math.Abs(int32(capture.Pixels[offset + 2]) - expectedB) > 4 {
                        throw InvalidOperationException("Android external image pixel mismatch")
                    }
                }
                sample(1u, 1u, 255, 0, 0)
                sample(7u, 1u, 0, 255, 0)
                sample(1u, 7u, 0, 0, 255)
                sample(7u, 7u, 255, 255, 0)
                source.Dispose()
                while released == 0 && Environment.TickCount64 < deadline {
                    window.Pump(0.0)
                    Thread.Yield()
                }
                if released != 1 { throw InvalidOperationException("Android external image release callback did not fire") }
            } finally {
                ReleaseBuffer(buffer)
            }
        }
    }
}
