package Goo.Android

import Goo
import System
import System.Runtime.InteropServices

/// Copies CPU-rendered pixels into the buffers of an Android native window.
internal sealed class AndroidSoftwarePresenter(nativeWindow nint, transparent bool) : SoftwarePresenter {
    private const FormatRgba int32 = 1
    private const FormatRgbx int32 = 2

    private var bufferWidth int32
    private var bufferHeight int32

    prop SupportsPerPixelAlpha bool { get -> transparent }

    func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        if bufferWidth != width || bufferHeight != height {
            let format = if transparent { FormatRgba } else { FormatRgbx }
            if ANativeWindow_setBuffersGeometry(nativeWindow, width, height, format) != 0 {
                return false
            }
            bufferWidth = width
            bufferHeight = height
        }
        unsafe {
            // Locking widens this to everything the returned buffer is missing.
            var dirty = NativeRect{Left: damage.X, Top: damage.Y, Right: damage.Right, Bottom: damage.Bottom}
            if ANativeWindow_lock(nativeWindow, out let buffer, ref dirty) != 0 {
                return false
            }
            let left = Math.Max(0, dirty.Left)
            let count = Math.Min(dirty.Right, Math.Min(width, buffer.Width)) - left
            let bottom = Math.Min(dirty.Bottom, Math.Min(height, buffer.Height))
            if count > 0 {
                let target = Span[uint32](buffer.Bits, buffer.Stride * buffer.Height)
                for y in Math.Max(0, dirty.Top) ... bottom {
                    SoftwarePixelOps.CopyBgraToRgba(
                        pixels.Slice(y * width + left, count),
                        target.Slice(y * buffer.Stride + left, count)
                    )
                }
            }
            return ANativeWindow_unlockAndPost(nativeWindow) == 0
        }
    }

    func Dispose() { }

    @StructLayout(LayoutKind.Sequential)
    private struct NativeRect {
        var Left int32
        var Top int32
        var Right int32
        var Bottom int32
    }

    /// Matches ANativeWindow_Buffer. Stride counts pixels, not bytes.
    @StructLayout(LayoutKind.Sequential)
    private unsafe struct NativeBuffer {
        var Width int32
        var Height int32
        var Stride int32
        var Format int32
        var Bits *uint32
        var Reserved0 uint32
        var Reserved1 uint32
        var Reserved2 uint32
        var Reserved3 uint32
        var Reserved4 uint32
        var Reserved5 uint32
    }

    shared {
        @DllImport("libandroid.so")
        private func ANativeWindow_setBuffersGeometry(window nint, width int32, height int32, format int32) int32;

        @DllImport("libandroid.so")
        private func ANativeWindow_lock(window nint, out buffer NativeBuffer, ref dirty NativeRect) int32;

        @DllImport("libandroid.so")
        private func ANativeWindow_unlockAndPost(window nint) int32;
    }
}
