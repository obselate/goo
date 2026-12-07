package Goo

import System
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
internal struct WindowsBitmapInfoHeader {
    internal var Size uint32
    internal var Width int32
    internal var Height int32
    internal var Planes uint16
    internal var BitCount uint16
    internal var Compression uint32
    internal var SizeImage uint32
    internal var XPelsPerMeter int32
    internal var YPelsPerMeter int32
    internal var ColorsUsed uint32
    internal var ColorsImportant uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct WindowsSoftwarePoint {
    internal var X int32
    internal var Y int32
}

@StructLayout(LayoutKind.Sequential)
internal struct WindowsSoftwareRect {
    internal var Left int32
    internal var Top int32
    internal var Right int32
    internal var Bottom int32
}

@StructLayout(LayoutKind.Sequential)
internal struct WindowsLayeredFrame {
    internal var Size uint32
    internal var DestinationDc nint
    internal var Destination nint
    internal var Extent nint
    internal var SourceDc nint
    internal var Source nint
    internal var ColorKey uint32
    internal var Blend nint
    internal var Flags uint32
    internal var Dirty nint
}

/// Shows opaque pixels through GDI and premultiplied alpha through a layered Win32 window.
internal sealed class WindowsSoftwarePresenter : SoftwarePresenter {
    private const ExtendedStyle int32 = -20
    private const LayeredStyle int64 = 0x80000L
    private const NoRedirectionBitmap int64 = 0x200000L
    private const SubclassId uint32 = 0x474F53u
    private const ExtentOffset int32 = 0
    private const SourceOffset int32 = 8
    private const BlendOffset int32 = 16
    private const DirtyOffset int32 = 24
    private let window nint
    private let expose Action
    private let callback SdlFocusSubclass
    private let powerNotification nint
    private let sessionNotification bool
    private var layeredScratch nint
    private var memoryDc nint
    private var bitmap nint
    private var originalBitmap nint
    private var mapped nint
    private var bitmapWidth int32
    private var bitmapHeight int32
    private var resetSurface bool
    private var layeredError int32
    private var disposed bool

    internal init(hwnd nint, transparent bool, expose Action) {
        window = hwnd
        this.expose = expose
        SupportsPerPixelAlpha = transparent
        if transparent {
            WindowsBackdrop.RestoreTransparentErase(hwnd)
            let style = GetExtendedStyle(hwnd)
            if (style & NoRedirectionBitmap) != 0L {
                throw PlatformNotSupportedException("Layered presentation requires a Win32 redirection surface")
            }
            if (style & LayeredStyle) != 0L { SetExtendedStyle(hwnd, style & ~LayeredStyle) }
            SetExtendedStyle(hwnd, style | LayeredStyle)
            if VulkanDiagnostics.Enabled {
                Console.Error.WriteLine("Win32 software presentation: path=UpdateLayeredWindowIndirect d3d=none hwnd=$hwnd"
                    + " exstyle-before=0x${style.ToString("x")} exstyle-after=0x${GetExtendedStyle(hwnd).ToString("x")}")
            }
            layeredScratch = Marshal.AllocHGlobal(48)
        }

        callback = WindowMessage
        if SetWindowSubclass(window, callback, nuint(SubclassId), nuint(0)) == 0 {
            if layeredScratch != nint(0) {
                Marshal.FreeHGlobal(layeredScratch)
                layeredScratch = nint(0)
            }
            throw InvalidOperationException("Cannot attach Win32 presentation notifications")
        }
        sessionNotification = WTSRegisterSessionNotification(window, 0u) != 0
        var setting = SessionDisplayStatus
        powerNotification = RegisterPowerSettingNotification(window, ref setting, 0u)
    }

    public prop SupportsPerPixelAlpha bool { get; }

    public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        var client = WindowsSoftwareRect{}
        if GetClientRect(window, out client) == 0 || client.Right != width || client.Bottom != height { return false }
        if SupportsPerPixelAlpha { return PresentLayered(pixels, width, height, damage) }

        let dc = GetDC(window)
        if dc == nint(0) { return false }
        try {
            var header = BitmapHeader(width, damage.Height)
            return SetDIBitsToDevice(dc, damage.X, damage.Y, uint32(damage.Width), uint32(damage.Height), damage.X,
                0, 0u, uint32(damage.Height), in pixels[damage.Y * width], in header, 0u) != 0
        } finally { ReleaseDC(window, dc) }
    }

    private func PresentLayered(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        var outer = WindowsSoftwareRect{}
        var origin = WindowsSoftwarePoint{}
        if GetWindowRect(window, out outer) == 0 || ClientToScreen(window, ref origin) == 0 { return false }
        let extentX = outer.Right - outer.Left
        let extentY = outer.Bottom - outer.Top
        let left = origin.X - outer.Left
        let top = origin.Y - outer.Top
        if left < 0 || top < 0 || width > extentX - left || height > extentY - top { return false }
        let recreated = resetSurface || memoryDc == nint(0) || extentX != bitmapWidth || extentY != bitmapHeight
        if !EnsureBitmap(extentX, extentY) { return false }

        let nativeFrame = left != 0 || top != 0 || width != extentX || height != extentY
        if nativeFrame {
            ZeroMemory(mapped, nuint(extentX * extentY * 4))
            DefWindowProc(window, 0x0317u, nuint(memoryDc), nint(2))
            GdiFlush()
            for row in 0 ... extentY {
                let rowStart = row * extentX
                let inside = row >= top && row < top + height
                for column in 0 ... (inside ? left : extentX) {
                    let byteOffset = (rowStart + column) * 4
                    Marshal.WriteInt32(mapped, byteOffset, Marshal.ReadInt32(mapped, byteOffset) | Int32.MinValue)
                }
                if inside {
                    for column in (left + width) ... extentX {
                        let byteOffset = (rowStart + column) * 4
                        Marshal.WriteInt32(mapped, byteOffset, Marshal.ReadInt32(mapped, byteOffset) | Int32.MinValue)
                    }
                }
            }
        }
        let copy = nativeFrame || recreated ? VulkanDamageRegion{Width: width, Height: height} : damage
        if !nativeFrame && copy.Width == width {
            let offset = copy.Y * width
            let count = copy.Height * width
            CopyPixels(mapped + nint(offset * 4), in pixels[offset], nuint(count * 4))
        } else {
            for row in copy.Y ... copy.Bottom {
                let srcOffset = row * width + copy.X
                let dstOffset = (top + row) * extentX + left + copy.X
                CopyPixels(mapped + nint(dstOffset * 4), in pixels[srcOffset], nuint(copy.Width * 4))
            }
        }

        Marshal.WriteInt32(layeredScratch, ExtentOffset, extentX)
        Marshal.WriteInt32(layeredScratch, ExtentOffset + 4, extentY)
        Marshal.WriteInt32(layeredScratch, SourceOffset, 0)
        Marshal.WriteInt32(layeredScratch, SourceOffset + 4, 0)
        Marshal.WriteInt32(layeredScratch, BlendOffset, int32(0x01FF0000u))
        Marshal.WriteInt32(layeredScratch, DirtyOffset, copy.X)
        Marshal.WriteInt32(layeredScratch, DirtyOffset + 4, copy.Y)
        Marshal.WriteInt32(layeredScratch, DirtyOffset + 8, copy.Right)
        Marshal.WriteInt32(layeredScratch, DirtyOffset + 12, copy.Bottom)

        var frame = WindowsLayeredFrame{
            Size: uint32(Marshal.SizeOf[WindowsLayeredFrame]()),
            Extent: layeredScratch + nint(ExtentOffset),
            SourceDc: memoryDc,
            Source: layeredScratch + nint(SourceOffset),
            Blend: layeredScratch + nint(BlendOffset),
            Flags: 10u,
            Dirty: nativeFrame || recreated ? nint(0) : layeredScratch + nint(DirtyOffset),
        }
        if UpdateLayeredWindowIndirect(window, in frame) != 0 { return true }
        let error = Marshal.GetLastPInvokeError()
        if error != layeredError && VulkanDiagnostics.Enabled {
            Console.Error.WriteLine("Win32 software presentation: UpdateLayeredWindowIndirect hwnd=$window error=$error")
        }
        layeredError = error
        return false
    }

    private func EnsureBitmap(width int32, height int32) bool {
        if !resetSurface && memoryDc != nint(0) && width == bitmapWidth && height == bitmapHeight { return true }
        ReleaseBitmap()
        resetSurface = false
        if int64(width) * height > Array.MaxLength / 4 { return false }
        memoryDc = CreateCompatibleDC(nint(0))
        if memoryDc == nint(0) { return false }
        var header = BitmapHeader(width, height)
        bitmap = CreateDIBSection(memoryDc, in header, 0u, out mapped, nint(0), 0u)
        if bitmap != nint(0) { originalBitmap = SelectObject(memoryDc, bitmap) }
        if originalBitmap == nint(0) || originalBitmap == nint(-1) {
            ReleaseBitmap()
            return false
        }
        bitmapWidth = width
        bitmapHeight = height
        return true
    }

    private func ReleaseBitmap() {
        if originalBitmap != nint(0) && originalBitmap != nint(-1) { SelectObject(memoryDc, originalBitmap) }
        if bitmap != nint(0) { DeleteObject(bitmap) }
        if memoryDc != nint(0) { DeleteDC(memoryDc) }
        originalBitmap = nint(0)
        bitmap = nint(0)
        memoryDc = nint(0)
        mapped = nint(0)
    }

    private func WindowMessage(hwnd nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint {
        let result = DefSubclassProc(hwnd, message, wparam, lparam)
        if message == 0x007Eu || message == 0x02B1u && (wparam == nuint(1) || wparam == nuint(3) || wparam == nuint(8))
            || message == 0x0218u && (wparam == nuint(18) || wparam == nuint(0x8013u) && lparam != nint(0)
            && Marshal.PtrToStructure[Guid](lparam) == SessionDisplayStatus && Marshal.ReadInt32(lparam, 20) != 0) {
            resetSurface = true
            expose()
        } else if message == 0x0086u && SupportsPerPixelAlpha {
            expose()
        }
        return result
    }

    public func Dispose() {
        if disposed { return }
        disposed = true
        RemoveWindowSubclass(window, callback, nuint(SubclassId))
        if sessionNotification { WTSUnRegisterSessionNotification(window) }
        if powerNotification != nint(0) { UnregisterPowerSettingNotification(powerNotification) }
        ReleaseBitmap()
        if layeredScratch != nint(0) {
            Marshal.FreeHGlobal(layeredScratch)
            layeredScratch = nint(0)
        }
    }

    shared {
        private let SessionDisplayStatus Guid = Guid("2b84c20e-ad23-4ddf-93db-05ffbd7efca5")

        internal func GetExtendedStyle(hwnd nint) int64 -> int64(GetWindowLongPtr(hwnd, ExtendedStyle))

        internal func HasRedirection(hwnd nint, transparent bool) bool ->
            hwnd != nint(0) && (GetExtendedStyle(hwnd) & (NoRedirectionBitmap | (transparent ? 0L : LayeredStyle))) == 0L

        private func SetExtendedStyle(hwnd nint, style int64) {
            if SetWindowLongPtr(hwnd, ExtendedStyle, nint(style)) == nint(0) && Marshal.GetLastPInvokeError() != 0
                || (GetExtendedStyle(hwnd) & LayeredStyle) != (style & LayeredStyle) {
                throw InvalidOperationException("Cannot enable per-pixel alpha on the Win32 window")
            }
        }

        private func BitmapHeader(width int32, height int32) WindowsBitmapInfoHeader ->
            WindowsBitmapInfoHeader{Size: uint32(Marshal.SizeOf[WindowsBitmapInfoHeader]()), Width: width, Height: -height,
                Planes: uint16(1), BitCount: uint16(32)}

        @DllImport("user32.dll") private func GetDC(window nint) nint;
        @DllImport("user32.dll") private func ReleaseDC(window nint, dc nint) int32;
        @DllImport("user32.dll") private func GetClientRect(window nint, out rect WindowsSoftwareRect) int32;
        @DllImport("user32.dll") private func GetWindowRect(window nint, out rect WindowsSoftwareRect) int32;
        @DllImport("user32.dll") private func ClientToScreen(window nint, ref point WindowsSoftwarePoint) int32;
        @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW")
        private func GetWindowLongPtr(window nint, index int32) nint;
        @DllImport("user32.dll", EntryPoint: "SetWindowLongPtrW", SetLastError: true)
        private func SetWindowLongPtr(window nint, index int32, value nint) nint;
        @DllImport("user32.dll", SetLastError: true)
        private func UpdateLayeredWindowIndirect(window nint, in frame WindowsLayeredFrame) int32;
        @DllImport("user32.dll", EntryPoint: "DefWindowProcW")
        private func DefWindowProc(window nint, message uint32, wparam nuint, lparam nint) nint;
        @DllImport("user32.dll")
        private func RegisterPowerSettingNotification(window nint, ref setting Guid, flags uint32) nint;
        @DllImport("user32.dll") private func UnregisterPowerSettingNotification(notification nint) int32;
        @DllImport("wtsapi32.dll") private func WTSRegisterSessionNotification(window nint, flags uint32) int32;
        @DllImport("wtsapi32.dll") private func WTSUnRegisterSessionNotification(window nint) int32;
        @DllImport("comctl32.dll")
        private func SetWindowSubclass(window nint, callback SdlFocusSubclass, id nuint, data nuint) int32;
        @DllImport("comctl32.dll")
        private func RemoveWindowSubclass(window nint, callback SdlFocusSubclass, id nuint) int32;
        @DllImport("comctl32.dll")
        private func DefSubclassProc(window nint, message uint32, wparam nuint, lparam nint) nint;
        @DllImport("gdi32.dll") private func CreateCompatibleDC(dc nint) nint;
        @DllImport("gdi32.dll") private func CreateDIBSection(dc nint, in header WindowsBitmapInfoHeader, usage uint32,
            out pixels nint, section nint, offset uint32) nint;
        @DllImport("gdi32.dll") private func SelectObject(dc nint, value nint) nint;
        @DllImport("gdi32.dll") private func DeleteObject(value nint) int32;
        @DllImport("gdi32.dll") private func DeleteDC(dc nint) int32;
        @DllImport("gdi32.dll") private func GdiFlush() int32;
        @DllImport("gdi32.dll") private func SetDIBitsToDevice(dc nint, x int32, y int32, width uint32, height uint32,
            sourceX int32, sourceY int32, startScan uint32, scanLines uint32, in bits uint32,
            in header WindowsBitmapInfoHeader, usage uint32) int32;
        @DllImport("kernel32.dll", EntryPoint: "RtlMoveMemory")
        private func CopyPixels(destination nint, in source uint32, length nuint);
        @DllImport("kernel32.dll", EntryPoint: "RtlZeroMemory")
        private func ZeroMemory(destination nint, length nuint);
    }
}
