package Goo

import System
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
internal struct AHardwareBufferDesc {
    var width uint32
    var height uint32
    var layers uint32
    var format uint32
    var usage uint64
    var stride uint32
    var rfu0 uint32
    var rfu1 uint64
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct VkAndroidHardwareBufferPropertiesANDROID {
    var sType int32
    var pNext *void
    var allocationSize uint64
    var memoryTypeBits uint32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct VkAndroidHardwareBufferFormatPropertiesANDROID {
    var sType int32
    var pNext *void
    var format int32
    var externalFormat uint64
    var formatFeatures uint32
    var samplerYcbcrConversionComponents VkComponentMapping
    var suggestedYcbcrModel int32
    var suggestedYcbcrRange int32
    var suggestedXChromaOffset int32
    var suggestedYChromaOffset int32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct VkImportAndroidHardwareBufferInfoANDROID {
    var sType int32
    var pNext *void
    var buffer nint
}

internal sealed class AndroidHardwareBufferHandle : SafeHandle {
    internal init(value nint) : base(nint(0), true) {
        Acquire(value)
        SetHandle(value)
    }

    public override prop IsInvalid bool { get -> handle == nint(0) }

    protected override func ReleaseHandle() bool {
        Release(handle)
        return true
    }

    shared {
        @DllImport("android", EntryPoint: "AHardwareBuffer_acquire")
        private func Acquire(buffer nint);

        @DllImport("android", EntryPoint: "AHardwareBuffer_release")
        private func Release(buffer nint);

        @DllImport("android", EntryPoint: "AHardwareBuffer_describe")
        internal func Describe(buffer nint, out desc AHardwareBufferDesc);
    }
}
