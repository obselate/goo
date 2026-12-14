package GooAndroidSmoke

import Goo
import System
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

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
    internal var Session GpuSurfaceSession?

    protected override func Build() Blob -> if let session = Session {
        Container{
            Width: 64,
            Height: 64,
            Children: [1]Blob{ GpuSurface{ Session: session, Width: 64, Height: 64, Fit: ContentFit.Fill } },
        }
    } else {
        Container{ Width: 64, Height: 64 }
    }
}

/// Verifies zero-copy AHardwareBuffer import and rendering through GpuSurfaceSession on Android.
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

        private func NextTickAsync(window Window, delayMs float64 = 8.0) Task {
            let completion = TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously)
            window.After(delayMs, () -> { completion.TrySetResult() })
            return completion.Task
        }

        /// Imports a synthetic AHardwareBuffer on Android when the device supports it and verifies sampled readback.
        public async func VerifyAsync(window Window) Task {
            if !OperatingSystem.IsAndroid() { return }
            let opened = window.CreateGpuSurfaceSession()
            if opened.Status == GpuSurfaceStatus.Unsupported { return }
            if opened.Status != GpuSurfaceStatus.Success {
                throw InvalidOperationException("Android CreateGpuSurfaceSession failed: " + opened.Status.ToString())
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
                if imported.Status == GpuSurfaceStatus.Unsupported { return }
                if imported.Status != GpuSurfaceStatus.Success {
                    throw InvalidOperationException("ImportAndroidHardwareBuffer failed: " + imported.Detail)
                }
                using let texture = imported.Texture!!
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
                var released = 0
                let pub = session.Publish(
                    texture,
                    GpuSurfaceFrame{
                        Width: 8,
                        Height: 4,
                        Orientation: 1,
                        AlphaMode: GpuSurfaceAlphaMode.Opaque,
                    },
                    GpuSurfaceSync{
                        Kind: GpuSurfaceSyncKind.AlreadyComplete,
                        ImageLayout: 1,
                        QueueFamily: 0xFFFFFFFDu,
                    },
                    (result GpuSurfaceFrameRelease) -> {
                        if result.Status == GpuSurfaceFrameStatus.Released { released++ }
                    }
                )
                if pub != GpuSurfaceStatus.Success {
                    throw InvalidOperationException("Android GPU surface publish failed: " + pub.ToString())
                }
                let deadline = Environment.TickCount64 + 5000L
                while !session.HasReadyFrame && Environment.TickCount64 < deadline {
                    await NextTickAsync(window, 8.0)
                }
                if !session.HasReadyFrame { throw InvalidOperationException("Android GPU surface did not become ready") }
                let offscreenResult = window.CreateOffscreenSession()
                if offscreenResult.Status != OffscreenRenderStatus.Success || offscreenResult.Session == nil {
                    throw InvalidOperationException("Android offscreen session unavailable: " + offscreenResult.Status.ToString())
                }
                using let offscreen = offscreenResult.Session!!
                let render = offscreen.RenderAsync(
                    AndroidExternalCell{ Session: session },
                    OffscreenRenderOptions{
                        Size: LayoutSize(64, 64),
                        PixelWidth: 64,
                        PixelHeight: 64,
                        Background: Color.Black,
                        MaxBytes: 134217728L,
                    },
                    CancellationToken.None
                )
                while !render.IsCompleted && Environment.TickCount64 < deadline {
                    offscreen.Service()
                    await NextTickAsync(window, 8.0)
                }
                let output = render.GetAwaiter().GetResult()
                if output.Status != OffscreenRenderStatus.Success || output.Capture == nil {
                    throw InvalidOperationException("Android GPU surface offscreen render failed: " + output.Status.ToString())
                }
                let capture = output.Capture!!
                let sample = (sampleX int32, sampleY int32, expectedR int32, expectedG int32, expectedB int32) -> {
                    let offset = (capture.Height * sampleY / 8 * capture.Width + capture.Width * sampleX / 8) * 4
                    if Math.Abs(int32(capture.Pixels[offset]) - expectedR) > 4
                        || Math.Abs(int32(capture.Pixels[offset + 1]) - expectedG) > 4
                        || Math.Abs(int32(capture.Pixels[offset + 2]) - expectedB) > 4 {
                        throw InvalidOperationException("Android GPU surface pixel mismatch")
                    }
                }
                sample(1, 1, 255, 0, 0)
                sample(7, 1, 0, 255, 0)
                sample(1, 7, 0, 0, 255)
                sample(7, 7, 255, 255, 0)
                session.Clear()
                while released == 0 && Environment.TickCount64 < deadline {
                    await NextTickAsync(window, 8.0)
                }
                if released != 1 { throw InvalidOperationException("Android GPU surface release callback did not fire") }
            } finally {
                ReleaseBuffer(buffer)
            }
        }
    }
}
