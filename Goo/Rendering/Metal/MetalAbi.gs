package Goo

import System
import System.Runtime.InteropServices

internal enum MtlPixelFormat {
  Invalid = 0;
  RGBA8Unorm = 70;
  RGBA8UnormSrgb = 71;
  BGRA8Unorm = 80;
  BGRA8UnormSrgb = 81;
  RGBA16Sint = 114;
  RGBA16Float = 115;
}

@Flags
internal enum MtlResourceOptions {
  CpuCacheModeDefault = 0;
  CpuCacheModeWriteCombined = 1;
  StorageModeShared = 0;
  StorageModeManaged = 16;
  StorageModePrivate = 32;
  HazardTrackingModeDefault = 0;
  HazardTrackingModeUntracked = 256;
}

internal enum MtlStorageMode {
  Shared = 0;
  Managed = 1;
  Private = 2;
}

@Flags
internal enum MtlTextureUsage {
  Unknown = 0;
  ShaderRead = 1;
  ShaderWrite = 2;
  RenderTarget = 4;
  PixelFormatView = 16;
}

internal enum MtlTextureType {
  Type2D = 2;
}

internal enum MtlLoadAction {
  DontCare = 0;
  Load = 1;
  Clear = 2;
}

internal enum MtlStoreAction {
  DontCare = 0;
  Store = 1;
}

internal enum MtlPrimitiveType {
  Triangle = 3;
  TriangleStrip = 4;
}

internal enum MtlBlendFactor {
  Zero = 0;
  One = 1;
  SourceAlpha = 4;
  OneMinusSourceAlpha = 5;
}

internal enum MtlBlendOperation {
  Add = 0;
}

internal enum MtlSamplerMinMagFilter {
  Nearest = 0;
  Linear = 1;
}

internal enum MtlSamplerMipFilter {
  NotMipmapped = 0;
  Nearest = 1;
  Linear = 2;
}

internal enum MtlSamplerAddressMode {
  ClampToEdge = 0;
}

internal enum MtlGpuFamily {
  Apple7 = 1007;
  Apple8 = 1008;
  Apple9 = 1009;
  Mac2 = 2002;
  Metal3 = 5001;
}

@StructLayout(LayoutKind.Sequential)
internal struct MtlOrigin {
  internal var X uint64
  internal var Y uint64
  internal var Z uint64
}

@StructLayout(LayoutKind.Sequential)
internal struct MtlSize {
  internal var Width uint64
  internal var Height uint64
  internal var Depth uint64
}

@StructLayout(LayoutKind.Sequential)
internal struct MtlRegion {
  internal var Origin MtlOrigin
  internal var Size MtlSize
}

@StructLayout(LayoutKind.Sequential)
internal struct MtlClearColor {
  internal var Red float64
  internal var Green float64
  internal var Blue float64
  internal var Alpha float64
}

@StructLayout(LayoutKind.Sequential)
internal struct MtlViewport {
  internal var OriginX float64
  internal var OriginY float64
  internal var Width float64
  internal var Height float64
  internal var ZNear float64
  internal var ZFar float64
}

@StructLayout(LayoutKind.Sequential)
internal struct MtlScissorRect {
  internal var X uint64
  internal var Y uint64
  internal var Width uint64
  internal var Height uint64
}

@StructLayout(LayoutKind.Sequential)
internal struct NsRange {
  internal var Location uint64
  internal var Length uint64
}

@StructLayout(LayoutKind.Sequential)
internal struct CgSize {
  internal var Width float64
  internal var Height float64
}

@StructLayout(LayoutKind.Sequential)
internal struct CgRect {
  internal var X float64
  internal var Y float64
  internal var Width float64
  internal var Height float64
}

internal struct MetalDeviceCapabilities {
  internal var DeviceName string
  internal var HasUnifiedMemory bool
  internal var IsLowPower bool
  internal var SupportsApple7 bool
  internal var SupportsMac2 bool
  internal var SupportsMetal3 bool

  internal func ToRenderingDeviceInfo() RenderingDeviceInfo {
    let kind = HasUnifiedMemory || IsLowPower
      ? RenderingDeviceKind.IntegratedGpu
      : RenderingDeviceKind.DiscreteGpu
    return RenderingDeviceInfo{ Kind: kind, Name: DeviceName ?? "" }
  }
}

/// Objective-C runtime, Metal.framework, QuartzCore, and libdispatch bindings for osx-arm64 and osx-x64.
internal unsafe shared class MetalAbi {
  private const MetalLib string = "/System/Library/Frameworks/Metal.framework/Metal"
  private const QuartzCoreLib string = "/System/Library/Frameworks/QuartzCore.framework/QuartzCore"
  internal const DispatchTimeForever uint64 = uint64.MaxValue
  private var quartzCore nint

  internal func EnsureFrameworksLoaded() {
    if quartzCore != nint(0) { return }
    let _ = NativeLibrary.Load(MetalLib)
    quartzCore = NativeLibrary.Load(QuartzCoreLib)
  }

  internal func TopLeftGravity(layer nint) nint {
    let flipped = SendBool(layer, Selector("contentsAreFlipped")) != uint8(0)
    let symbol = flipped ? "kCAGravityBottomLeft" : "kCAGravityTopLeft"
    return Marshal.ReadIntPtr(NativeLibrary.GetExport(quartzCore, symbol))
  }

  internal func CreateSystemDefaultDevice() nint {
    EnsureFrameworksLoaded()
    return MTLCreateSystemDefaultDevice()
  }

  internal func ProbeCapabilities(device nint) MetalDeviceCapabilities {
    let pool = PushAutoreleasePool()
    try {
      let name = ReadNsString(SendPtr(device, MetalSelectors.Name))
      let unified = SendBool(device, MetalSelectors.HasUnifiedMemory) != uint8(0)
      let lowPower = SendBool(device, MetalSelectors.IsLowPower) != uint8(0)
      let apple7 = SendBoolInt64(device, MetalSelectors.SupportsFamily, int64(MtlGpuFamily.Apple7)) != uint8(0)
      let mac2 = SendBoolInt64(device, MetalSelectors.SupportsFamily, int64(MtlGpuFamily.Mac2)) != uint8(0)
      let metal3 = SendBoolInt64(device, MetalSelectors.SupportsFamily, int64(MtlGpuFamily.Metal3)) != uint8(0)
      return MetalDeviceCapabilities{
        DeviceName: name,
        HasUnifiedMemory: unified,
        IsLowPower: lowPower,
        SupportsApple7: apple7,
        SupportsMac2: mac2,
        SupportsMetal3: metal3,
      }
    } finally { PopAutoreleasePool(pool) }
  }

  internal func GetClass(name string) nint -> objc_getClass(name)
  internal func Selector(name string) nint -> sel_registerName(name)
  internal func Retain(obj nint) nint -> obj != nint(0) ? objc_retain(obj) : nint(0)
  internal func Release(obj nint) { if obj != nint(0) { objc_release(obj) } }
  internal func PushAutoreleasePool() nint -> objc_autoreleasePoolPush()
  internal func PopAutoreleasePool(pool nint) { if pool != nint(0) { objc_autoreleasePoolPop(pool) } }

  internal func MsgSendRect(receiver nint, selector nint) CgRect {
    if RuntimeInformation.ProcessArchitecture == Architecture.X64 {
      SendRectStret(out var rect, receiver, selector)
      return rect
    }
    return SendRectArm64(receiver, selector)
  }

  internal func MsgSendClearColor(receiver nint, selector nint) MtlClearColor {
    if RuntimeInformation.ProcessArchitecture == Architecture.X64 {
      SendClearColorStret(out var color, receiver, selector)
      return color
    }
    return SendClearColorArm64(receiver, selector)
  }

  internal func CreateNsString(value string) nint ->
    SendUtf8(objc_getClass("NSString"), sel_registerName("stringWithUTF8String:"), value)

  internal func ReadNsString(nsString nint) string {
    if nsString == nint(0) { return "" }
    let utf8Ptr = SendPtr(nsString, sel_registerName("UTF8String"))
    return Marshal.PtrToStringUTF8(utf8Ptr) ?? ""
  }

  internal func ReadError(nsError nint) string {
    if nsError == nint(0) { return "unknown Metal error" }
    return ReadNsString(SendPtr(nsError, MetalSelectors.LocalizedDescription))
  }

  internal func CreateSemaphore(initialCount nint) nint -> dispatch_semaphore_create(initialCount)
  internal func WaitSemaphore(semaphore nint, timeoutNs uint64) nint -> dispatch_semaphore_wait(semaphore, timeoutNs)
  internal func SignalSemaphore(semaphore nint) nint -> dispatch_semaphore_signal(semaphore)
  internal func ReleaseDispatchObject(obj nint) { if obj != nint(0) { dispatch_release(obj) } }

  @DllImport("/System/Library/Frameworks/Metal.framework/Metal") private func MTLCreateSystemDefaultDevice() nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_getClass(@MarshalAs(UnmanagedType.LPUTF8Str) name string) nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func sel_registerName(@MarshalAs(UnmanagedType.LPUTF8Str) name string) nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_retain(obj nint) nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_release(obj nint);
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_autoreleasePoolPush() nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_autoreleasePoolPop(pool nint);

  @DllImport("/usr/lib/libSystem.B.dylib") private func dispatch_semaphore_create(value nint) nint;
  @DllImport("/usr/lib/libSystem.B.dylib") private func dispatch_semaphore_wait(dsema nint, timeout uint64) nint;
  @DllImport("/usr/lib/libSystem.B.dylib") private func dispatch_semaphore_signal(dsema nint) nint;
  @DllImport("/usr/lib/libSystem.B.dylib") private func dispatch_release(obj nint);
  @DllImport("/usr/lib/libSystem.B.dylib", EntryPoint: "memcpy")
  internal func CopyBytes(destination nint, source nint, count nuint) nint;

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendPtr(receiver nint, sel nint) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoid(receiver nint, sel nint);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendBool(receiver nint, sel nint) uint8;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendUInt64(receiver nint, sel nint) uint64;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidPtr(receiver nint, sel nint, arg0 nint);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidBool(receiver nint, sel nint, arg0 uint8);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidUInt64(receiver nint, sel nint, arg0 uint64);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidFloat(receiver nint, sel nint, arg0 float32);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidDouble(receiver nint, sel nint, arg0 float64);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidSize(receiver nint, sel nint, size CgSize);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidClearColor(receiver nint, sel nint, color MtlClearColor);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidViewport(receiver nint, sel nint, viewport MtlViewport);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidScissor(receiver nint, sel nint, scissor MtlScissorRect);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidRange(receiver nint, sel nint, modifiedRange NsRange);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendBoolUInt64UInt64(receiver nint, sel nint, arg0 uint64, arg1 uint64) uint8;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendBoolInt64(receiver nint, sel nint, arg0 int64) uint8;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendPtrPtr(receiver nint, sel nint, arg0 nint) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendPtrUInt64(receiver nint, sel nint, arg0 uint64) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendPtrUInt64UInt64(receiver nint, sel nint, arg0 uint64, arg1 uint64) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendPtrPtrOutErr(receiver nint, sel nint, arg0 nint, out err nint) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendPtrPtrPtrOutErr(receiver nint, sel nint, arg0 nint, arg1 nint, out err nint) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendUtf8(receiver nint, sel nint, @MarshalAs(UnmanagedType.LPUTF8Str) arg0 string) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidPtrUInt64(receiver nint, sel nint, arg0 nint, arg1 uint64);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidPtrUInt64UInt64(receiver nint, sel nint, arg0 nint, arg1 uint64, arg2 uint64);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendVoidBytesUInt64UInt64(receiver nint, sel nint, bytes nint, length uint64, index uint64);

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendDrawPrimitivesBaseInstance(
    receiver nint, sel nint,
    primitiveType uint64, vertexStart uint64, vertexCount uint64,
    instanceCount uint64, baseInstance uint64
  );

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendDispatchThreadgroups(
    receiver nint, sel nint,
    threadgroupsPerGrid MtlSize, threadsPerThreadgroup MtlSize
  );

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendReplaceRegion(
    receiver nint, sel nint,
    region MtlRegion, mipmapLevel uint64, withBytes nint, bytesPerRow uint64
  );

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendNewTextureView(
    receiver nint, sel nint,
    pixelFormat uint64, textureType uint64, levels NsRange, slices NsRange
  ) nint;

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendCopyTextureToTexture(
    receiver nint, sel nint,
    sourceTexture nint, sourceSlice uint64, sourceLevel uint64,
    sourceOrigin MtlOrigin, sourceSize MtlSize,
    destinationTexture nint, destinationSlice uint64, destinationLevel uint64,
    destinationOrigin MtlOrigin
  );

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  internal func SendCopyTextureToBuffer(
    receiver nint, sel nint,
    sourceTexture nint, sourceSlice uint64, sourceLevel uint64,
    sourceOrigin MtlOrigin, sourceSize MtlSize,
    destinationBuffer nint, destinationOffset uint64,
    destinationBytesPerRow uint64, destinationBytesPerImage uint64
  );

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  private func SendRectArm64(receiver nint, sel nint) CgRect;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend_stret")
  private func SendRectStret(out rect CgRect, receiver nint, sel nint);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
  private func SendClearColorArm64(receiver nint, sel nint) MtlClearColor;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend_stret")
  private func SendClearColorStret(out color MtlClearColor, receiver nint, sel nint);
}

internal shared class MetalSelectors {
  internal let Name nint = MetalAbi.Selector("name")
  internal let HasUnifiedMemory nint = MetalAbi.Selector("hasUnifiedMemory")
  internal let IsLowPower nint = MetalAbi.Selector("isLowPower")
  internal let SupportsFamily nint = MetalAbi.Selector("supportsFamily:")
  internal let NewCommandQueue nint = MetalAbi.Selector("newCommandQueue")
  internal let NewSharedEvent nint = MetalAbi.Selector("newSharedEvent")
  internal let WaitUntilSignaledValue nint = MetalAbi.Selector("waitUntilSignaledValue:timeoutMS:")
  internal let SignaledValue nint = MetalAbi.Selector("signaledValue")
  internal let NewBufferWithLengthOptions nint = MetalAbi.Selector("newBufferWithLength:options:")
  internal let Contents nint = MetalAbi.Selector("contents")
  internal let DidModifyRange nint = MetalAbi.Selector("didModifyRange:")
  internal let NewTextureWithDescriptor nint = MetalAbi.Selector("newTextureWithDescriptor:")
  internal let NewTextureView nint = MetalAbi.Selector("newTextureViewWithPixelFormat:textureType:levels:slices:")
  internal let ReplaceRegionMipmapLevelWithBytesBytesPerRow nint =
    MetalAbi.Selector("replaceRegion:mipmapLevel:withBytes:bytesPerRow:")
  internal let NewSamplerStateWithDescriptor nint = MetalAbi.Selector("newSamplerStateWithDescriptor:")
  internal let NewLibraryWithSourceOptionsError nint = MetalAbi.Selector("newLibraryWithSource:options:error:")
  internal let NewFunctionWithName nint = MetalAbi.Selector("newFunctionWithName:")
  internal let NewRenderPipelineStateWithDescriptorError nint =
    MetalAbi.Selector("newRenderPipelineStateWithDescriptor:error:")
  internal let NewComputePipelineStateWithFunctionError nint =
    MetalAbi.Selector("newComputePipelineStateWithFunction:error:")
  internal let CommandBuffer nint = MetalAbi.Selector("commandBuffer")
  internal let RenderCommandEncoderWithDescriptor nint = MetalAbi.Selector("renderCommandEncoderWithDescriptor:")
  internal let ComputeCommandEncoder nint = MetalAbi.Selector("computeCommandEncoder")
  internal let BlitCommandEncoder nint = MetalAbi.Selector("blitCommandEncoder")
  internal let InLiveResize nint = MetalAbi.Selector("inLiveResize")
  internal let PresentDrawable nint = MetalAbi.Selector("presentDrawable:")
  internal let EncodeSignalEventValue nint = MetalAbi.Selector("encodeSignalEvent:value:")
  internal let Commit nint = MetalAbi.Selector("commit")
  internal let WaitUntilScheduled nint = MetalAbi.Selector("waitUntilScheduled")
  internal let Present nint = MetalAbi.Selector("present")
  internal let WaitUntilCompleted nint = MetalAbi.Selector("waitUntilCompleted")
  internal let EndEncoding nint = MetalAbi.Selector("endEncoding")
  internal let SetRenderPipelineState nint = MetalAbi.Selector("setRenderPipelineState:")
  internal let SetComputePipelineState nint = MetalAbi.Selector("setComputePipelineState:")
  internal let SetViewport nint = MetalAbi.Selector("setViewport:")
  internal let SetScissorRect nint = MetalAbi.Selector("setScissorRect:")
  internal let SetVertexBufferOffsetAtIndex nint = MetalAbi.Selector("setVertexBuffer:offset:atIndex:")
  internal let SetVertexBytesLengthAtIndex nint = MetalAbi.Selector("setVertexBytes:length:atIndex:")
  internal let SetFragmentBufferOffsetAtIndex nint = MetalAbi.Selector("setFragmentBuffer:offset:atIndex:")
  internal let SetFragmentBytesLengthAtIndex nint = MetalAbi.Selector("setFragmentBytes:length:atIndex:")
  internal let SetFragmentTextureAtIndex nint = MetalAbi.Selector("setFragmentTexture:atIndex:")
  internal let SetFragmentSamplerStateAtIndex nint = MetalAbi.Selector("setFragmentSamplerState:atIndex:")
  internal let SetBufferOffsetAtIndex nint = MetalAbi.Selector("setBuffer:offset:atIndex:")
  internal let SetBytesLengthAtIndex nint = MetalAbi.Selector("setBytes:length:atIndex:")
  internal let SetTextureAtIndex nint = MetalAbi.Selector("setTexture:atIndex:")
  internal let SetSamplerStateAtIndex nint = MetalAbi.Selector("setSamplerState:atIndex:")
  internal let DrawPrimitivesBaseInstance nint =
    MetalAbi.Selector("drawPrimitives:vertexStart:vertexCount:instanceCount:baseInstance:")
  internal let DispatchThreadgroups nint =
    MetalAbi.Selector("dispatchThreadgroups:threadsPerThreadgroup:")
  internal let SynchronizeResource nint = MetalAbi.Selector("synchronizeResource:")
  internal let CopyFromTextureToTexture nint =
    MetalAbi.Selector("copyFromTexture:sourceSlice:sourceLevel:sourceOrigin:sourceSize:toTexture:destinationSlice:destinationLevel:destinationOrigin:")
  internal let CopyFromTextureToBuffer nint =
    MetalAbi.Selector("copyFromTexture:sourceSlice:sourceLevel:sourceOrigin:sourceSize:toBuffer:destinationOffset:destinationBytesPerRow:destinationBytesPerImage:")
  internal let Texture nint = MetalAbi.Selector("texture")
  internal let RenderPassDescriptor nint = MetalAbi.Selector("renderPassDescriptor")
  internal let ColorAttachments nint = MetalAbi.Selector("colorAttachments")
  internal let ObjectAtIndexedSubscript nint = MetalAbi.Selector("objectAtIndexedSubscript:")
  internal let SetTexture nint = MetalAbi.Selector("setTexture:")
  internal let SetLoadAction nint = MetalAbi.Selector("setLoadAction:")
  internal let SetStoreAction nint = MetalAbi.Selector("setStoreAction:")
  internal let SetClearColor nint = MetalAbi.Selector("setClearColor:")
  internal let Alloc nint = MetalAbi.Selector("alloc")
  internal let Init nint = MetalAbi.Selector("init")
  internal let SetVertexFunction nint = MetalAbi.Selector("setVertexFunction:")
  internal let SetFragmentFunction nint = MetalAbi.Selector("setFragmentFunction:")
  internal let SetPixelFormat nint = MetalAbi.Selector("setPixelFormat:")
  internal let SetBlendingEnabled nint = MetalAbi.Selector("setBlendingEnabled:")
  internal let SetSourceRgbBlendFactor nint = MetalAbi.Selector("setSourceRGBBlendFactor:")
  internal let SetDestinationRgbBlendFactor nint = MetalAbi.Selector("setDestinationRGBBlendFactor:")
  internal let SetRgbBlendOperation nint = MetalAbi.Selector("setRgbBlendOperation:")
  internal let SetSourceAlphaBlendFactor nint = MetalAbi.Selector("setSourceAlphaBlendFactor:")
  internal let SetDestinationAlphaBlendFactor nint = MetalAbi.Selector("setDestinationAlphaBlendFactor:")
  internal let SetAlphaBlendOperation nint = MetalAbi.Selector("setAlphaBlendOperation:")
  internal let SetTextureType nint = MetalAbi.Selector("setTextureType:")
  internal let SetWidth nint = MetalAbi.Selector("setWidth:")
  internal let SetHeight nint = MetalAbi.Selector("setHeight:")
  internal let SetMipmapLevelCount nint = MetalAbi.Selector("setMipmapLevelCount:")
  internal let SetUsage nint = MetalAbi.Selector("setUsage:")
  internal let SetStorageMode nint = MetalAbi.Selector("setStorageMode:")
  internal let SetMinFilter nint = MetalAbi.Selector("setMinFilter:")
  internal let SetMagFilter nint = MetalAbi.Selector("setMagFilter:")
  internal let SetMipFilter nint = MetalAbi.Selector("setMipFilter:")
  internal let SetSAddressMode nint = MetalAbi.Selector("setSAddressMode:")
  internal let SetTAddressMode nint = MetalAbi.Selector("setTAddressMode:")
  internal let SetLodMinClamp nint = MetalAbi.Selector("setLodMinClamp:")
  internal let SetLodMaxClamp nint = MetalAbi.Selector("setLodMaxClamp:")
  internal let LocalizedDescription nint = MetalAbi.Selector("localizedDescription")
}
