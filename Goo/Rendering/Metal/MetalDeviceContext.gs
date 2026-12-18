package Goo

import System
import System.Collections.Generic
import System.IO
import System.IO.Compression
import System.Text

internal enum MetalBuiltInPipeline {
  BatchedUiFast = 0;
  BatchedUi = 1;
  PathBand = 2;
  PathStroke = 3;
  TextFast = 4;
  Text = 5;
  TextPaint = 6;
  Blend = 7;
  BlendReplace = 8;
  BackdropBlur = 9;
}

internal shared class MetalShaderAssets {
  internal func ReadMsl(fileName string) string {
    let asm = typeof(MetalShaderAssets).Assembly
    using let s = asm.GetManifestResourceStream("Goo.Metal.Shaders." + fileName)
    if s == nil { throw FileNotFoundException("Goo Metal shader asset is missing", fileName) }
    using let gz = GZipStream(s, CompressionMode.Decompress)
    return Encoding.UTF8.GetString(BoundedInput.ReadAll(gz, 4194304, "Metal shader asset"))
  }
}

internal unsafe sealed class MetalDeviceContext : IDisposable {
  private let gate object = Object()
  private let builtInPipelines Dictionary[uint64, nint] = Dictionary[uint64, nint]()
  private let effectPipelines Dictionary[uint64, nint] = Dictionary[uint64, nint]()
  private let vertexFunctions Dictionary[string, nint] = Dictionary[string, nint](StringComparer.Ordinal)
  private let fragmentFunctions Dictionary[string, nint] = Dictionary[string, nint](StringComparer.Ordinal)
  private var backdropMipCompute nint
  private var refCount int32 = 1
  private var disposed bool

  internal let Device nint
  internal let CommandQueue nint
  internal let Capabilities MetalDeviceCapabilities
  internal let LinearSampler nint
  internal let NearestSampler nint
  internal let MipLinearSampler nint
  internal let FallbackWhiteTexture nint
  internal let FallbackTransparentTexture nint
  internal let FallbackZeroBuffer nint

  internal init() {
    let created = MetalAbi.CreateSystemDefaultDevice()
    if created == nint(0) {
      throw GraphicsUnavailableException("No Metal GPU device is available on this macOS host.")
    }
    Device = created
    Capabilities = MetalAbi.ProbeCapabilities(created)
    if !Capabilities.SupportsMac2 && !Capabilities.SupportsApple7 {
      MetalAbi.Release(created)
      throw GraphicsUnavailableException(
        "Metal device '${Capabilities.DeviceName}' lacks MTLGPUFamilyMac2 or Apple7 support.")
    }
    CommandQueue = MetalAbi.SendPtr(Device, MetalSelectors.NewCommandQueue)
    if CommandQueue == nint(0) {
      MetalAbi.Release(Device)
      throw GraphicsUnavailableException("MTLDevice.newCommandQueue returned null.")
    }
    try {
      LinearSampler = CreateSampler(MtlSamplerMinMagFilter.Linear, MtlSamplerMipFilter.NotMipmapped)
      NearestSampler = CreateSampler(MtlSamplerMinMagFilter.Nearest, MtlSamplerMipFilter.NotMipmapped)
      MipLinearSampler = CreateSampler(MtlSamplerMinMagFilter.Linear, MtlSamplerMipFilter.Linear)
      FallbackWhiteTexture = CreateSolidTexture(255, 255, 255, 255)
      FallbackTransparentTexture = CreateSolidTexture(0, 0, 0, 0)
      let opts = Capabilities.HasUnifiedMemory
        ? uint64(MtlResourceOptions.StorageModeShared)
        : uint64(MtlResourceOptions.StorageModeManaged)
      FallbackZeroBuffer = MetalAbi.SendPtrUInt64UInt64(Device, MetalSelectors.NewBufferWithLengthOptions, 256uL, opts)
      if FallbackZeroBuffer != nint(0) {
        let ptr = MetalAbi.SendPtr(FallbackZeroBuffer, MetalSelectors.Contents)
        Span[uint8](*uint8(ptr), 256).Clear()
        if !Capabilities.HasUnifiedMemory {
          MetalAbi.SendVoidRange(FallbackZeroBuffer, MetalSelectors.DidModifyRange, NsRange{ Location: 0uL, Length: 256uL })
        }
      }
    } catch {
      ReleaseResources()
      rethrow
    }
  }

  internal prop RenderingDevice RenderingDeviceInfo { get -> Capabilities.ToRenderingDeviceInfo() }

  internal func Retain() MetalDeviceContext {
    lock gate {
      ObjectDisposedException.ThrowIf(disposed, "MetalDeviceContext")
      refCount++
      return this
    }
  }

  internal func GetBuiltInPipeline(kind MetalBuiltInPipeline, format MtlPixelFormat) nint {
    let key = (uint64(int32(kind)) << 16) | uint64(int32(format))
    lock gate {
      if builtInPipelines.TryGetValue(key, out var existing) { return existing }
      let (vertName, fragName, blend) = switch kind {
        case MetalBuiltInPipeline.BatchedUiFast: ("batched_ui.vert.metal", "batched_ui_fast.frag.metal", true)
        case MetalBuiltInPipeline.BatchedUi: ("batched_ui.vert.metal", "batched_ui.frag.metal", true)
        case MetalBuiltInPipeline.PathBand: ("path_band.vert.metal", "path_band.frag.metal", true)
        case MetalBuiltInPipeline.PathStroke: ("path_band.vert.metal", "path_stroke.frag.metal", true)
        case MetalBuiltInPipeline.TextFast: ("browser_text.vert.metal", "browser_text_fast.frag.metal", true)
        case MetalBuiltInPipeline.Text: ("browser_text.vert.metal", "browser_text.frag.metal", true)
        case MetalBuiltInPipeline.TextPaint: ("browser_text.vert.metal", "browser_text_paint.frag.metal", true)
        case MetalBuiltInPipeline.Blend: ("analytic.vert.metal", "analytic_blend.frag.metal", true)
        case MetalBuiltInPipeline.BlendReplace: ("analytic.vert.metal", "analytic_blend.frag.metal", false)
        case MetalBuiltInPipeline.BackdropBlur: ("analytic.vert.metal", "backdrop_blur.frag.metal", true)
        default: throw ArgumentOutOfRangeException("kind")
      }
      let vertFn = GetBuiltInFunction(vertName, vertexFunctions)
      let fragFn = GetBuiltInFunction(fragName, fragmentFunctions)
      let pso = BuildRenderPipeline(vertFn, fragFn, format, blend)
      builtInPipelines[key] = pso
      return pso
    }
  }

  internal func GetBackdropMipComputePipeline() nint {
    lock gate {
      if backdropMipCompute != nint(0) { return backdropMipCompute }
      let pool = MetalAbi.PushAutoreleasePool()
      try {
        let lib = CompileMslLibrary(MetalShaderAssets.ReadMsl("backdrop_mip.comp.metal"))
        try {
          let fn = GetLibraryFunction(lib, "main_0")
          try {
            let pso = MetalAbi.SendPtrPtrOutErr(
              Device, MetalSelectors.NewComputePipelineStateWithFunctionError, fn, out var err)
            if pso == nint(0) {
              throw InvalidOperationException("Metal compute pipeline failed: " + MetalAbi.ReadError(err))
            }
            backdropMipCompute = pso
            return pso
          } finally { MetalAbi.Release(fn) }
        } finally { MetalAbi.Release(lib) }
      } finally { MetalAbi.PopAutoreleasePool(pool) }
    }
  }

  internal func GetShaderEffectPipeline(program ShaderProgram, format MtlPixelFormat) nint {
    guard let msl = program.MetalMsl else {
      throw NotSupportedException("Shader program does not include compiled Metal MSL; recompile with Goo.ShaderTool.")
    }
    let key = (program.ProgramId << 17) | ((program.ReplacesBackdrop ? 1uL : 0uL) << 16) | uint64(int32(format))
    lock gate {
      if effectPipelines.TryGetValue(key, out var existing) { return existing }
      let pool = MetalAbi.PushAutoreleasePool()
      try {
        let vertFn = GetBuiltInFunction("shader_effect.vert.metal", vertexFunctions)
        let fragLib = CompileMslLibrary(msl)
        try {
          let fragFn = GetLibraryFunction(fragLib, program.MetalEntryPoint)
          try {
            let pso = BuildRenderPipeline(vertFn, fragFn, format, !program.ReplacesBackdrop)
            effectPipelines[key] = pso
            return pso
          } finally { MetalAbi.Release(fragFn) }
        } finally { MetalAbi.Release(fragLib) }
      } finally { MetalAbi.PopAutoreleasePool(pool) }
    }
  }

  private func GetBuiltInFunction(fileName string, cache Dictionary[string, nint]) nint {
    if cache.TryGetValue(fileName, out var existing) { return existing }
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      let lib = CompileMslLibrary(MetalShaderAssets.ReadMsl(fileName))
      try {
        let fn = GetLibraryFunction(lib, "main_0")
        cache[fileName] = fn
        return fn
      } finally { MetalAbi.Release(lib) }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
  }

  private func CompileMslLibrary(mslSource string) nint {
    let nsSrc = MetalAbi.CreateNsString(mslSource)
    let lib = MetalAbi.SendPtrPtrPtrOutErr(
      Device, MetalSelectors.NewLibraryWithSourceOptionsError, nsSrc, nint(0), out var err)
    if lib == nint(0) {
      throw InvalidOperationException("MTLDevice.newLibraryWithSource failed: " + MetalAbi.ReadError(err))
    }
    return lib
  }

  private func GetLibraryFunction(library nint, entryName string) nint {
    let nsName = MetalAbi.CreateNsString(entryName)
    let fn = MetalAbi.SendPtrPtr(library, MetalSelectors.NewFunctionWithName, nsName)
    if fn == nint(0) {
      throw InvalidOperationException("MTLLibrary.newFunctionWithName('$entryName') returned null")
    }
    return fn
  }

  private func BuildRenderPipeline(vertFn nint, fragFn nint, format MtlPixelFormat, blend bool) nint {
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      let descCls = MetalAbi.GetClass("MTLRenderPipelineDescriptor")
      let desc = MetalAbi.SendPtr(MetalAbi.SendPtr(descCls, MetalSelectors.Alloc), MetalSelectors.Init)
      try {
        MetalAbi.SendVoidPtr(desc, MetalSelectors.SetVertexFunction, vertFn)
        MetalAbi.SendVoidPtr(desc, MetalSelectors.SetFragmentFunction, fragFn)
        let attachments = MetalAbi.SendPtr(desc, MetalSelectors.ColorAttachments)
        let color0 = MetalAbi.SendPtrUInt64(attachments, MetalSelectors.ObjectAtIndexedSubscript, 0uL)
        MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetPixelFormat, uint64(int32(format)))
        MetalAbi.SendVoidBool(color0, MetalSelectors.SetBlendingEnabled, blend ? uint8(1) : uint8(0))
        if blend {
          MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetSourceRgbBlendFactor, uint64(MtlBlendFactor.One))
          MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetDestinationRgbBlendFactor, uint64(MtlBlendFactor.OneMinusSourceAlpha))
          MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetRgbBlendOperation, uint64(MtlBlendOperation.Add))
          MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetSourceAlphaBlendFactor, uint64(MtlBlendFactor.One))
          MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetDestinationAlphaBlendFactor, uint64(MtlBlendFactor.OneMinusSourceAlpha))
          MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetAlphaBlendOperation, uint64(MtlBlendOperation.Add))
        }
        let pso = MetalAbi.SendPtrPtrOutErr(
          Device, MetalSelectors.NewRenderPipelineStateWithDescriptorError, desc, out var err)
        if pso == nint(0) {
          throw InvalidOperationException("MTLRenderPipelineState creation failed: " + MetalAbi.ReadError(err))
        }
        return pso
      } finally { MetalAbi.Release(desc) }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
  }

  private func CreateSampler(filter MtlSamplerMinMagFilter, mipFilter MtlSamplerMipFilter) nint {
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      let cls = MetalAbi.GetClass("MTLSamplerDescriptor")
      let desc = MetalAbi.SendPtr(MetalAbi.SendPtr(cls, MetalSelectors.Alloc), MetalSelectors.Init)
      try {
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetMinFilter, uint64(int32(filter)))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetMagFilter, uint64(int32(filter)))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetMipFilter, uint64(int32(mipFilter)))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetSAddressMode, uint64(MtlSamplerAddressMode.ClampToEdge))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetTAddressMode, uint64(MtlSamplerAddressMode.ClampToEdge))
        if mipFilter != MtlSamplerMipFilter.NotMipmapped {
          MetalAbi.SendVoidFloat(desc, MetalSelectors.SetLodMinClamp, 0.0F)
          MetalAbi.SendVoidFloat(desc, MetalSelectors.SetLodMaxClamp, 16.0F)
        }
        let samp = MetalAbi.SendPtrPtr(Device, MetalSelectors.NewSamplerStateWithDescriptor, desc)
        if samp == nint(0) { throw InvalidOperationException("MTLSamplerState creation failed") }
        return samp
      } finally { MetalAbi.Release(desc) }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
  }

  private func CreateSolidTexture(r uint8, g uint8, b uint8, a uint8) nint {
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      let cls = MetalAbi.GetClass("MTLTextureDescriptor")
      let desc = MetalAbi.SendPtr(MetalAbi.SendPtr(cls, MetalSelectors.Alloc), MetalSelectors.Init)
      try {
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetTextureType, uint64(MtlTextureType.Type2D))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetPixelFormat, uint64(MtlPixelFormat.RGBA8Unorm))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetWidth, 1uL)
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetHeight, 1uL)
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetUsage, uint64(MtlTextureUsage.ShaderRead))
        let storage = Capabilities.HasUnifiedMemory ? MtlStorageMode.Shared : MtlStorageMode.Managed
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetStorageMode, uint64(int32(storage)))
        let tex = MetalAbi.SendPtrPtr(Device, MetalSelectors.NewTextureWithDescriptor, desc)
        if tex == nint(0) { throw InvalidOperationException("Fallback MTLTexture creation failed") }
        let px *uint8 = stackalloc[4]uint8
        px[0] = r
        px[1] = g
        px[2] = b
        px[3] = a
        let reg = MtlRegion{
          Origin: MtlOrigin{ X: 0uL, Y: 0uL, Z: 0uL },
          Size: MtlSize{ Width: 1uL, Height: 1uL, Depth: 1uL },
        }
        MetalAbi.SendReplaceRegion(tex, MetalSelectors.ReplaceRegionMipmapLevelWithBytesBytesPerRow,
          reg, 0uL, nint(px), 4uL)
        return tex
      } finally { MetalAbi.Release(desc) }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
  }

  public func Dispose() {
    var shouldFree = false
    lock gate {
      if disposed { return }
      refCount--
      if refCount <= 0 {
        disposed = true
        shouldFree = true
      }
    }
    if shouldFree { ReleaseResources() }
  }

  private func ReleaseResources() {
    for pso in builtInPipelines.Values { MetalAbi.Release(pso) }
    builtInPipelines.Clear()
    for pso in effectPipelines.Values { MetalAbi.Release(pso) }
    effectPipelines.Clear()
    for fn in vertexFunctions.Values { MetalAbi.Release(fn) }
    vertexFunctions.Clear()
    for fn in fragmentFunctions.Values { MetalAbi.Release(fn) }
    fragmentFunctions.Clear()
    if backdropMipCompute != nint(0) {
      MetalAbi.Release(backdropMipCompute)
      backdropMipCompute = nint(0)
    }
    MetalAbi.Release(FallbackZeroBuffer)
    MetalAbi.Release(FallbackTransparentTexture)
    MetalAbi.Release(FallbackWhiteTexture)
    MetalAbi.Release(MipLinearSampler)
    MetalAbi.Release(NearestSampler)
    MetalAbi.Release(LinearSampler)
    MetalAbi.Release(CommandQueue)
    MetalAbi.Release(Device)
  }
}
