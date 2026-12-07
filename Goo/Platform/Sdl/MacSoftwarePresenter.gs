package Goo

import System
import System.Runtime.InteropServices

/// Shows CPU-rendered pixels in a Cocoa NSWindow via a dedicated CALayer backed by a 3-slot BGRA IOSurface ring.
internal sealed class MacSoftwarePresenter : SoftwarePresenter {
    private struct Slot {
        internal var Surface nint
        internal var Stale VulkanDamageRegion
    }

    private const PixelFormatBgra int32 = 0x42475241
    private const CfNumberSInt32Type int32 = 3
    private const MetalViewTag int32 = 255
    private const LayerAutoresizingMask int32 = 18
    private let window nint
    private let slots []Slot = [3]Slot
    private var layer nint
    private var opaqueRow []uint32 = Array.Empty[uint32]()
    private var surfaceWidth int32
    private var surfaceHeight int32
    private var disposed bool

    internal init(nsWindow nint, transparent bool) {
        window = nsWindow
        SupportsPerPixelAlpha = transparent
        if window == nint(0) {
            throw GraphicsUnavailableException("macOS software presentation requires a Cocoa NSWindow")
        }
        EnsureFrameworks()
        let contentView = Send(window, sel_registerName("contentView"))
        if contentView == nint(0) {
            throw GraphicsUnavailableException("macOS software presentation requires a Cocoa contentView")
        }
        // Detach any stale SDL3_cocoametalview (tag 255) left behind after a Vulkan->Software failover.
        let metalView = SendValue(contentView, sel_registerName("viewWithTag:"), nint(MetalViewTag))
        if metalView != nint(0) && metalView != contentView {
            Send(metalView, sel_registerName("removeFromSuperview"))
        }
        SetBool(contentView, sel_registerName("setWantsLayer:"), uint8(1))
        let rootLayer = Send(contentView, sel_registerName("layer"))
        if rootLayer == nint(0) {
            throw GraphicsUnavailableException("macOS software presentation requires a layer-backed contentView")
        }
        let layerClass = objc_getClass("CALayer")
        if layerClass == nint(0) {
            throw GraphicsUnavailableException("Cannot resolve QuartzCore CALayer")
        }
        layer = Send(Send(layerClass, sel_registerName("alloc")), sel_registerName("init"))
        if layer == nint(0) {
            throw GraphicsUnavailableException("Cannot allocate QuartzCore CALayer")
        }
        let transactionClass = objc_getClass("CATransaction")
        Send(transactionClass, sel_registerName("begin"))
        SetBool(transactionClass, sel_registerName("setDisableActions:"), uint8(1))
        SetFrame(layer, sel_registerName("setFrame:"), GetBounds(rootLayer))
        SetValue(layer, sel_registerName("setAutoresizingMask:"), nint(LayerAutoresizingMask))
        SetDouble(layer, sel_registerName("setZPosition:"), 1000.0)
        SetBool(layer, sel_registerName("setOpaque:"), transparent ? uint8(0) : uint8(1))
        SetValue(rootLayer, sel_registerName("addSublayer:"), layer)
        Send(transactionClass, sel_registerName("commit"))
    }

    public prop SupportsPerPixelAlpha bool { get; }

    public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        if disposed || layer == nint(0) || width <= 0 || height <= 0 { return false }
        if surfaceWidth != width || surfaceHeight != height {
            ReleaseSurfaces()
            surfaceWidth = width
            surfaceHeight = height
        }
        var slotIndex = -1
        for index in 0 ... slots.Length {
            let surface = slots[index].Surface
            if surface == nint(0) || IOSurfaceIsInUse(surface) == uint8(0) {
                slotIndex = index
                break
            }
        }
        if slotIndex < 0 { return false }
        if slots[slotIndex].Surface == nint(0) {
            let created = CreateSurface(width, height)
            if created == nint(0) { return false }
            slots[slotIndex] = Slot{Surface: created, Stale: VulkanDamageRegion{Width: width, Height: height}}
        }

        let surface = slots[slotIndex].Surface
        if IOSurfaceLock(surface, 0u, nint(0)) != 0 { return false }
        try {
            let baseAddress = IOSurfaceGetBaseAddress(surface)
            let stride = int32(IOSurfaceGetBytesPerRow(surface))
            if baseAddress == nint(0) || stride < width * 4 { return false }
            let copy = unionSoftwareDamage(slots[slotIndex].Stale, damage)
            if SupportsPerPixelAlpha {
                for row in copy.Y ... copy.Bottom {
                    let srcOffset = row * width + copy.X
                    let dst = baseAddress + nint(row * stride + copy.X * 4)
                    CopyPixels(dst, in pixels[srcOffset], nuint(copy.Width * 4))
                }
            } else {
                if opaqueRow.Length < copy.Width { opaqueRow = [Math.Max(width, copy.Width)]uint32 }
                for row in copy.Y ... copy.Bottom {
                    let srcOffset = row * width + copy.X
                    for column in 0 ... copy.Width {
                        opaqueRow[column] = pixels[srcOffset + column] | 0xFF000000u
                    }
                    let dst = baseAddress + nint(row * stride + copy.X * 4)
                    CopyPixels(dst, in opaqueRow[0], nuint(copy.Width * 4))
                }
            }
        } finally {
            IOSurfaceUnlock(surface, 0u, nint(0))
        }

        slots[slotIndex].Stale = VulkanDamageRegion{}
        for other in 0 ... slots.Length {
            if other != slotIndex && slots[other].Surface != nint(0) {
                slots[other].Stale = unionSoftwareDamage(slots[other].Stale, damage)
            }
        }

        let contentView = Send(window, sel_registerName("contentView"))
        let rootLayer = contentView != nint(0) ? Send(contentView, sel_registerName("layer")) : nint(0)
        var backingScale = GetDouble(window, sel_registerName("backingScaleFactor"))
        if backingScale <= 0.0 { backingScale = 1.0 }
        let transactionClass = objc_getClass("CATransaction")
        Send(transactionClass, sel_registerName("begin"))
        SetBool(transactionClass, sel_registerName("setDisableActions:"), uint8(1))
        if rootLayer != nint(0) {
            SetFrame(layer, sel_registerName("setFrame:"), GetBounds(rootLayer))
        }
        SetDouble(layer, sel_registerName("setContentsScale:"), backingScale)
        SetValue(layer, sel_registerName("setContents:"), surface)
        Send(transactionClass, sel_registerName("commit"))
        Send(transactionClass, sel_registerName("flush"))
        return true
    }

    private func ReleaseSurfaces() {
        if layer != nint(0) {
            let transactionClass = objc_getClass("CATransaction")
            Send(transactionClass, sel_registerName("begin"))
            SetBool(transactionClass, sel_registerName("setDisableActions:"), uint8(1))
            SetValue(layer, sel_registerName("setContents:"), nint(0))
            Send(transactionClass, sel_registerName("commit"))
        }
        for index in 0 ... slots.Length {
            let surface = slots[index].Surface
            if surface != nint(0) {
                CFRelease(surface)
                slots[index] = Slot{}
            }
        }
    }

    public func Dispose() {
        if disposed { return }
        disposed = true
        ReleaseSurfaces()
        if layer != nint(0) {
            Send(layer, sel_registerName("removeFromSuperlayer"))
            Send(layer, sel_registerName("release"))
            layer = nint(0)
        }
        opaqueRow = Array.Empty[uint32]()
    }

    shared {
        private var frameworksLoaded bool
        private var cfKeyCallbacks nint
        private var cfValueCallbacks nint
        private var keyWidth nint
        private var keyHeight nint
        private var keyBytesPerElement nint
        private var keyBytesPerRow nint
        private var keyAllocSize nint
        private var keyPixelFormat nint

        private func EnsureFrameworks() {
            if frameworksLoaded { return }
            NativeLibrary.Load("/System/Library/Frameworks/QuartzCore.framework/QuartzCore")
            let cf = NativeLibrary.Load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
            let ioSurface = NativeLibrary.Load("/System/Library/Frameworks/IOSurface.framework/IOSurface")
            cfKeyCallbacks = NativeLibrary.GetExport(cf, "kCFTypeDictionaryKeyCallBacks")
            cfValueCallbacks = NativeLibrary.GetExport(cf, "kCFTypeDictionaryValueCallBacks")
            keyWidth = Marshal.ReadIntPtr(NativeLibrary.GetExport(ioSurface, "kIOSurfaceWidth"))
            keyHeight = Marshal.ReadIntPtr(NativeLibrary.GetExport(ioSurface, "kIOSurfaceHeight"))
            keyBytesPerElement = Marshal.ReadIntPtr(NativeLibrary.GetExport(ioSurface, "kIOSurfaceBytesPerElement"))
            keyBytesPerRow = Marshal.ReadIntPtr(NativeLibrary.GetExport(ioSurface, "kIOSurfaceBytesPerRow"))
            keyAllocSize = Marshal.ReadIntPtr(NativeLibrary.GetExport(ioSurface, "kIOSurfaceAllocSize"))
            keyPixelFormat = Marshal.ReadIntPtr(NativeLibrary.GetExport(ioSurface, "kIOSurfacePixelFormat"))
            frameworksLoaded = true
        }

        private func CreateSurface(width int32, height int32) nint {
            let bytesPerRow = (width * 4 + 63) & ~63
            let allocSize = checked(bytesPerRow * height)
            let properties = CFDictionaryCreateMutable(nint(0), nint(6), cfKeyCallbacks, cfValueCallbacks)
            if properties == nint(0) { return nint(0) }
            try {
                SetIntProperty(properties, keyWidth, width)
                SetIntProperty(properties, keyHeight, height)
                SetIntProperty(properties, keyBytesPerElement, 4)
                SetIntProperty(properties, keyBytesPerRow, bytesPerRow)
                SetIntProperty(properties, keyAllocSize, allocSize)
                SetIntProperty(properties, keyPixelFormat, PixelFormatBgra)
                return IOSurfaceCreate(properties)
            } finally {
                CFRelease(properties)
            }
        }

        private func SetIntProperty(dictionary nint, key nint, value int32) {
            var local = value
            let number = CFNumberCreate(nint(0), CfNumberSInt32Type, in local)
            if number == nint(0) { return }
            try { CFDictionarySetValue(dictionary, key, number) }
            finally { CFRelease(number) }
        }

        private func GetBounds(target nint) BackdropMacRect {
            let selector = sel_registerName("bounds")
            if RuntimeInformation.ProcessArchitecture == Architecture.X64 {
                GetRectX64(out var rect, target, selector)
                return rect
            }
            return GetRect(target, selector)
        }

        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFDictionaryCreateMutable(allocator nint, capacity nint, keyCallbacks nint, valueCallbacks nint) nint;
        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFDictionarySetValue(dictionary nint, key nint, value nint);
        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFNumberCreate(allocator nint, theType int32, in value int32) nint;
        @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        private func CFRelease(value nint);

        @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
        private func IOSurfaceCreate(properties nint) nint;
        @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
        private func IOSurfaceIsInUse(surface nint) uint8;
        @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
        private func IOSurfaceLock(surface nint, options uint32, seed nint) int32;
        @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
        private func IOSurfaceUnlock(surface nint, options uint32, seed nint) int32;
        @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
        private func IOSurfaceGetBaseAddress(surface nint) nint;
        @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
        private func IOSurfaceGetBytesPerRow(surface nint) nint;

        @DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "memcpy")
        private func CopyPixels(destination nint, in source uint32, count nuint) nint;

        @DllImport("/usr/lib/libobjc.A.dylib") private func objc_getClass(name string) nint;
        @DllImport("/usr/lib/libobjc.A.dylib") private func sel_registerName(name string) nint;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func Send(receiver nint, selector nint) nint;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func SendValue(receiver nint, selector nint, value nint) nint;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func GetDouble(receiver nint, selector nint) float64;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func GetRect(receiver nint, selector nint) BackdropMacRect;
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend_stret") private func GetRectX64(out rect BackdropMacRect, receiver nint, selector nint);
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func SetValue(receiver nint, selector nint, value nint);
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func SetBool(receiver nint, selector nint, value uint8);
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func SetDouble(receiver nint, selector nint, value float64);
        @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func SetFrame(receiver nint, selector nint, frame BackdropMacRect);
    }
}
