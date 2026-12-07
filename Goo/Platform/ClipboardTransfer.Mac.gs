package Goo

import System
import System.Collections.Generic
import System.IO
import System.Runtime.InteropServices

internal unsafe partial class ClipboardTransfer {
  shared {
    private const ImageIO string = "/System/Library/Frameworks/ImageIO.framework/ImageIO"
    private var imageIoWidthKey nint
    private var imageIoHeightKey nint

    private func EnsureImageIoDimensionKeys() {
      if imageIoWidthKey != nint(0) && imageIoHeightKey != nint(0) { return }
      let library = NativeLibrary.Load(ImageIO)
      imageIoWidthKey = Marshal.ReadIntPtr(NativeLibrary.GetExport(library, "kCGImagePropertyPixelWidth"))
      imageIoHeightKey = Marshal.ReadIntPtr(NativeLibrary.GetExport(library, "kCGImagePropertyPixelHeight"))
    }

    @DllImport("/usr/lib/libobjc.A.dylib") private func objc_getClass(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib") private func sel_registerName(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib") internal func objc_autoreleasePoolPush() nint;
    @DllImport("/usr/lib/libobjc.A.dylib") internal func objc_autoreleasePoolPop(pool nint);
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func MacSend(receiver nint, selector nint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func MacSendArg(receiver nint, selector nint, argument nint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func MacCount(receiver nint, selector nint) nuint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func MacAt(receiver nint, selector nint, index nuint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend") private func MacBoolArg(receiver nint, selector nint, argument nint) uint8;
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFRelease(value nint);
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFDataCreate(allocator nint, bytes * uint8, length nint) nint;
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFDataCreateMutable(allocator nint, capacity nint) nint;
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFDataGetLength(data nint) nint;
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFDataGetBytePtr(data nint) nint;
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFDictionaryGetValue(dictionary nint, key nint) nint;
    @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation") private func CFNumberGetValue(number nint, formatType nint, ref value int64) uint8;
    @DllImport("/System/Library/Frameworks/ImageIO.framework/ImageIO") private func CGImageSourceCreateWithData(data nint, options nint) nint;
    @DllImport("/System/Library/Frameworks/ImageIO.framework/ImageIO") private func CGImageSourceCopyPropertiesAtIndex(source nint, index nuint, options nint) nint;
    @DllImport("/System/Library/Frameworks/ImageIO.framework/ImageIO") private func CGImageSourceCreateImageAtIndex(source nint, index nuint, options nint) nint;
    @DllImport("/System/Library/Frameworks/ImageIO.framework/ImageIO") private func CGImageDestinationCreateWithData(data nint, formatType nint, count nuint, options nint) nint;
    @DllImport("/System/Library/Frameworks/ImageIO.framework/ImageIO") private func CGImageDestinationAddImage(destination nint, image nint, properties nint);
    @DllImport("/System/Library/Frameworks/ImageIO.framework/ImageIO") private func CGImageDestinationFinalize(destination nint) uint8;

    private func MacString(value string) nint {
      let bytes = Marshal.StringToCoTaskMemUTF8(value)
      try { return MacSendArg(objc_getClass("NSString"), sel_registerName("stringWithUTF8String:"), bytes) }
      finally { Marshal.FreeCoTaskMem(bytes) }
    }

    private func MacPasteboard() nint -> MacSend(objc_getClass("NSPasteboard"), sel_registerName("generalPasteboard"))

    private func MacHasFiles() bool {
      let pool = objc_autoreleasePoolPush()
      try {
        let types = MacSend(MacPasteboard(), sel_registerName("types"))
        return MacBoolArg(types, sel_registerName("containsObject:"), MacString("public.file-url")) != 0 ||
          MacBoolArg(types, sel_registerName("containsObject:"), MacString("NSFilenamesPboardType")) != 0
      } finally { objc_autoreleasePoolPop(pool) }
    }

    private func MacReadFiles(offer nint) ClipboardFiles {
      let pool = objc_autoreleasePoolPush()
      try {
        let board = if offer == nint(0) { MacPasteboard() } else { offer }
        let items = MacSend(board, sel_registerName("pasteboardItems"))
        let count = MacCount(items, sel_registerName("count"))
        if count > nuint(NativeFilePaths.MaxCount + 1) { throw ClipboardLimitException("Clipboard exceeds 4097 pasteboard items") }
        let paths = List[string](int32(count))
        let formatType = MacString("public.file-url")
        var units = 0
        for i in 0 ... int32(count) {
          let item = MacAt(items, sel_registerName("objectAtIndex:"), nuint(i))
          let value = MacSendArg(item, sel_registerName("stringForType:"), formatType)
          if value == nint(0) { continue }
          if MacCount(value, sel_registerName("length")) > nuint(131072) { throw ClipboardLimitException("Clipboard file URL exceeds its text budget") }
          let uri = BoundedUtf8(MacSend(value, sel_registerName("UTF8String")), 524288)
          let parsed = ParseFiles(uri, false)
          for path in parsed.Paths { NativeFilePaths.Add(paths, path, ref units) }
        }
        if paths.Count == 0 {
          let names = MacSendArg(board, sel_registerName("propertyListForType:"), MacString("NSFilenamesPboardType"))
          if names != nint(0) {
            if MacBoolArg(names, sel_registerName("isKindOfClass:"), objc_getClass("NSArray")) == 0 { throw IOException("Native file names are not an array") }
            let length = MacCount(names, sel_registerName("count"))
            if length > nuint(NativeFilePaths.MaxCount) { throw ClipboardLimitException("Native file list exceeds 4096 paths") }
            paths.EnsureCapacity(int32(length))
            for i in 0 ... int32(length) {
              let name = MacAt(names, sel_registerName("objectAtIndex:"), nuint(i))
              if MacBoolArg(name, sel_registerName("isKindOfClass:"), objc_getClass("NSString")) == 0 { throw IOException("Native file path is not text") }
              if MacCount(name, sel_registerName("length")) > nuint(NativeFilePaths.MaxPathUnits) { throw ClipboardLimitException("Native file path exceeds its text budget") }
              NativeFilePaths.Add(paths, BoundedUtf8(MacSend(name, sel_registerName("UTF8String")), NativeFilePaths.MaxUtf8Bytes), ref units)
            }
          }
        }
        return ClipboardFiles(if paths.Count == 0 { ClipboardReadStatus.Empty } else { ClipboardReadStatus.Success }, paths.ToArray())
      } finally { objc_autoreleasePoolPop(pool) }
    }

    private func MacImageToPng(bytes []uint8) []uint8 {
      let pool = objc_autoreleasePoolPush()
      var data nint
      var source nint
      var properties nint
      var image nint
      var output nint
      var destination nint
      try {
        fixed pointer * uint8 = bytes{ data = CFDataCreate(nint(0), pointer, nint(bytes.Length)) }
        if data == nint(0) { throw IOException("Cannot copy native clipboard image") }
        source = CGImageSourceCreateWithData(data, nint(0))
        if source == nint(0) { throw InvalidDataException("Unsupported native clipboard image") }
        properties = CGImageSourceCopyPropertiesAtIndex(source, nuint(0), nint(0))
        if properties == nint(0) { throw InvalidDataException("Native image has no dimensions") }
        EnsureImageIoDimensionKeys()
        let widthNumber = CFDictionaryGetValue(properties, imageIoWidthKey)
        let heightNumber = CFDictionaryGetValue(properties, imageIoHeightKey)
        var width = 0L
        var height = 0L
        if widthNumber == nint(0) || heightNumber == nint(0)
          || CFNumberGetValue(widthNumber, nint(4), ref width) == 0 || CFNumberGetValue(heightNumber, nint(4), ref height) == 0 {
            throw InvalidDataException("Native image has invalid dimensions")
          }
        if width > int32.MaxValue || height > int32.MaxValue || width <= 0 || height <= 0 { throw ClipboardLimitException("Native image dimensions exceed the budget") }
        ClipboardBitmap.ValidateDimensions(int32(width), int32(height))
        image = CGImageSourceCreateImageAtIndex(source, nuint(0), nint(0))
        if image == nint(0) { throw InvalidDataException("Native image decode failed") }
        output = CFDataCreateMutable(nint(0), nint(0))
        if output == nint(0) { throw IOException("Cannot allocate PNG output") }
        destination = CGImageDestinationCreateWithData(output, MacString("public.png"), nuint(1), nint(0))
        if destination == nint(0) { throw IOException("PNG conversion is unavailable") }
        CGImageDestinationAddImage(destination, image, nint(0))
        if CGImageDestinationFinalize(destination) == 0 { throw InvalidDataException("PNG conversion failed") }
        let length = CFDataGetLength(output)
        if length < nint(0) || length > nint(MaxImageBytes) { throw ClipboardLimitException("Normalized PNG exceeds 64 MiB") }
        let result = [int32(length)]uint8
        Marshal.Copy(CFDataGetBytePtr(output), result, 0, result.Length)
        return result
      } finally {
        if destination != nint(0) { CFRelease(destination) }
        if output != nint(0) { CFRelease(output) }
        if image != nint(0) { CFRelease(image) }
        if properties != nint(0) { CFRelease(properties) }
        if source != nint(0) { CFRelease(source) }
        if data != nint(0) { CFRelease(data) }
        objc_autoreleasePoolPop(pool)
      }
    }
  }
}
