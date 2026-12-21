package Goo

import System
import System.Collections.Generic
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading

internal func vkDestroyTraced[H any](
  dev VkDevice, kind FrameResourceKind, src string, acc VulkanObjectAccounting?,
  ref h H, zero H, raw uint64, destroy Action[H]) {
  if EqualityComparer[H].Default.Equals(h, zero) { return }
  let stale = h
  h = zero
  destroy(stale)
  if let rec = FrameRecorder.Current {
    let id = rec.NativeResource(kind, uint64(dev), raw, remove: true)
    rec.Resource(kind, id, VulkanDiagnosticEventIds.PipelineDestroy, src, device: uint64(dev))
  }
  acc?.Release()
}

internal enum VulkanShaderId {
  AnalyticVert; ShaderEffectVert; BatchedUiVert; BatchedUiFrag; BatchedUiFastFrag; BatchedUiFlatFrag; BatchedUiFlatUnclippedFrag; BatchedUiOpaqueFrag; BatchedUiOpaqueGradFrag; BatchedUiShadowFrag;
  BlendFrag; BackdropBlurFrag; BackdropBlurFastFrag; PathVert; PathFastFrag; PathFrag; PathStrokeFrag;
  TextVert; TextFrag; TextFastFrag; TextUnclippedFrag; TextPaintFrag; BackdropMipComp;
}

internal enum VulkanPipelineLayoutId {
  Primitive; Blend; ShaderEffect; BackdropBlur; BackdropMip; Text;
}

internal enum VulkanBuiltInPipeline {
  TextUnclipped; TextFast; BatchedUiFlatUnclipped; BatchedUiFlat; BatchedUiOpaque; BatchedUiOpaqueGrad; BatchedUiShadow; BatchedUiFast; Text; BatchedUi; Blend;
  BlendReplace; BackdropBlur; BackdropBlurFast; PathFast; Path; PathStroke; TextPaint;
}

internal data struct VulkanGraphicsPipelineSpec(
  Vertex VulkanShaderId, Fragment VulkanShaderId, Layout VulkanPipelineLayoutId, TriangleStrip bool,
  BlendEnabled bool = true, Warmup bool = true)

internal struct VulkanPipelineSlot {
  internal var Handle VkPipeline
  internal var Creating bool
}

internal data struct VulkanRetiredPipelineEntry(Pipeline VkPipeline, RetireSerial uint64)

internal sealed class VulkanShaderEffectPipelineEntry(
  owner VulkanSharedPrimitiveFormatState, digest []uint8, spirv []uint8,
  replacesBackdrop bool, pinned bool) {
  internal let Owner VulkanSharedPrimitiveFormatState = owner
  internal let Digest []uint8 = digest
  internal let Spirv []uint8 = spirv
  internal let ReplacesBackdrop bool = replacesBackdrop
  internal var Pinned bool = pinned
  internal var Pipeline VkPipeline
  internal var LastUseSerial uint64
  internal var AccessTick uint64
  internal var Creating bool
  internal var Evicted bool
}

private func profilePipe(rec FrameRecorder, devId uint64, h VkPipeline) {
  if h == VkPipeline.Null { return }
  let id = rec.NativeResource(FrameResourceKind.Pipeline, devId, h.Raw)
  rec.Resource(FrameResourceKind.Pipeline, id, VulkanDiagnosticEventIds.PipelineCreate, "pipeline", device: devId, baseline: true)
}

internal unsafe sealed partial class VulkanSharedPrimitiveFormatState : IDisposable {
  private const UnpinnedCap int32 = 64

  shared {
    private let Specs []VulkanGraphicsPipelineSpec = []VulkanGraphicsPipelineSpec{
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextUnclippedFrag, VulkanPipelineLayoutId.Text, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextFastFrag, VulkanPipelineLayoutId.Text, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiFlatUnclippedFrag, VulkanPipelineLayoutId.Primitive, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiFlatFrag, VulkanPipelineLayoutId.Primitive, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiOpaqueFrag, VulkanPipelineLayoutId.Primitive, true, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiOpaqueGradFrag, VulkanPipelineLayoutId.Primitive, true, false, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiShadowFrag, VulkanPipelineLayoutId.Primitive, true, true, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiFastFrag, VulkanPipelineLayoutId.Primitive, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextFrag, VulkanPipelineLayoutId.Text, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiFrag, VulkanPipelineLayoutId.Primitive, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BlendFrag, VulkanPipelineLayoutId.Blend, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BlendFrag, VulkanPipelineLayoutId.Blend, true, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BackdropBlurFrag, VulkanPipelineLayoutId.BackdropBlur, true, false, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BackdropBlurFastFrag, VulkanPipelineLayoutId.BackdropBlur, true, false, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.PathVert, VulkanShaderId.PathFastFrag, VulkanPipelineLayoutId.Primitive, true, true, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.PathVert, VulkanShaderId.PathFrag, VulkanPipelineLayoutId.Primitive, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.PathVert, VulkanShaderId.PathStrokeFrag, VulkanPipelineLayoutId.Primitive, true, true, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextPaintFrag, VulkanPipelineLayoutId.Text, false),
    }

    internal let FullColorWriteMask uint32 =
      uint32(VkConstants.VK_COLOR_COMPONENT_R_BIT) | uint32(VkConstants.VK_COLOR_COMPONENT_G_BIT)
      | uint32(VkConstants.VK_COLOR_COMPONENT_B_BIT) | uint32(VkConstants.VK_COLOR_COMPONENT_A_BIT)
  }

  private let owner VulkanSharedPrimitiveState
  private let format VkFormat
  private let isRgba bool
  private let pipelineGate object = Object()
  private let shaderEffectPipelines List[VulkanShaderEffectPipelineEntry] =
    List[VulkanShaderEffectPipelineEntry](16)
  private let retired List[VulkanRetiredPipelineEntry] = List[VulkanRetiredPipelineEntry](8)
  private let slots []VulkanPipelineSlot = [18]VulkanPipelineSlot
  private var creating int32
  private var prepStopped int32
  private var nextTick uint64
  private var disposed bool

  internal prop Format VkFormat { get -> format }
  internal func Pipe(kind VulkanBuiltInPipeline) VkPipeline -> ResolvePipeline(kind)
  internal func Layout(id VulkanPipelineLayoutId) VkPipelineLayout -> owner.Layout(id)
  internal func PeekPipeline(kind VulkanBuiltInPipeline) VkPipeline ->
    VkPipeline(Volatile.Read(in Unsafe.As[VkPipeline, uint64](ref slots[int32(kind)].Handle)))
  internal prop RetiredPipelineCount int32 { get { lock pipelineGate { return retired.Count } } }

  internal init(owner VulkanSharedPrimitiveState, targetFormat VkFormat) {
    if targetFormat != VkConstants.VK_FORMAT_R8G8B8A8_UNORM && targetFormat != VkConstants.VK_FORMAT_B8G8R8A8_UNORM {
      throw ArgumentException("Vulkan primitive pipeline requires UNORM RGBA", "targetFormat")
    }
    this.owner = owner
    format = targetFormat
    isRgba = targetFormat == VkConstants.VK_FORMAT_R8G8B8A8_UNORM
  }

  internal func ProfileResources(rec FrameRecorder) {
    let devId = uint64(owner.Device)
    lock pipelineGate {
      for i in 0 ... slots.Length { profilePipe(rec, devId, slots[i].Handle) }
      for e in shaderEffectPipelines { profilePipe(rec, devId, e.Pipeline) }
    }
  }

  internal func StopPreparation() -> Volatile.Write(ref prepStopped, 1)

  internal func MaterializePipelines() {
    for i in 0 ... Specs.Length {
      if Volatile.Read(in prepStopped) != 0 { return }
      if Specs[i].Warmup { let _ = ResolvePipeline(VulkanBuiltInPipeline(i)) }
    }
  }

  private func DestroyPipe(ref p VkPipeline) {
    let (dev, vk) = (owner.Device, owner.Dispatch)
    vkDestroyTraced(dev, FrameResourceKind.Pipeline, "pipeline.destroy", owner.ObjectAccounting,
      ref p, VkPipeline.Null, p.Raw, (x) -> { vk.vkDestroyPipeline(dev, x, nil) })
  }

  private func ResolvePipeline(kind VulkanBuiltInPipeline) VkPipeline {
    let cur = PeekPipeline(kind)
    if !cur.IsNull { return cur }
    return CreateBuiltInPipeline(int32(kind))
  }

  private func CreateBuiltInPipeline(idx int32) VkPipeline {
    lock pipelineGate {
      while slots[idx].Creating { Monitor.Wait(pipelineGate) }
      ObjectDisposedException.ThrowIf(disposed, "VulkanSharedPrimitiveFormatState")
      if !slots[idx].Handle.IsNull { return slots[idx].Handle }
      slots[idx].Creating = true
      creating++
    }
    var pipe VkPipeline
    try {
      let s = Specs[idx]
      let topo = s.TriangleStrip
        ? VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP : VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST
      pipe = VulkanPipelineFactory.CreateGraphics(
        owner.Device, owner.Dispatch, owner.PipelineCache, owner.ObjectAccounting,
        owner.ResolveShaderModule(s.Vertex), owner.ResolveShaderModule(s.Fragment),
        owner.Layout(s.Layout), format, topo, s.BlendEnabled, FullColorWriteMask, nil)
      return pipe
    } finally {
      lock pipelineGate {
        Volatile.Write(ref Unsafe.As[VkPipeline, uint64](ref slots[idx].Handle), pipe.Raw)
        slots[idx].Creating = false
        creating--
        Monitor.PulseAll(pipelineGate)
      }
    }
  }

  private func GetCached(p ShaderProgram) VulkanShaderEffectPipelineEntry? ->
    isRgba ? p.CachedRgbaPipelineEntry : p.CachedBgraPipelineEntry

  private func SetCached(p ShaderProgram, e VulkanShaderEffectPipelineEntry?) {
    if isRgba { p.CachedRgbaPipelineEntry = e } else { p.CachedBgraPipelineEntry = e }
  }

  private func Touch(e VulkanShaderEffectPipelineEntry, serial uint64, pinned bool) {
    nextTick++
    e.AccessTick = nextTick
    if pinned { e.Pinned = true }
    if serial > e.LastUseSerial { e.LastUseSerial = serial }
  }

  internal func ResolveShaderEffectPipeline(
    effect Shader, serial uint64 = 0uL, pinned bool = false) VkPipeline ->
    ResolveShaderEffectPipeline(effect.Program, serial, pinned)

  internal func ResolveShaderEffectPipeline(
    program ShaderProgram, serial uint64 = 0uL, pinned bool = false) VkPipeline {
    ObjectDisposedException.ThrowIf(disposed, "VulkanSharedPrimitiveFormatState")
    let (entry, make) = ReserveEffect(program, serial, pinned || program.IsBuiltIn)
    if !make { return entry.Pipeline }
    return CreateShaderEffectPipeline(program, entry)
  }

  private func CreateShaderEffectPipeline(
    program ShaderProgram, entry VulkanShaderEffectPipelineEntry) VkPipeline {
    var pipe VkPipeline
    let (dev, vk) = (owner.Device, owner.Dispatch)
    try {
      var frag = VulkanPipelineFactory.CreateShaderModule(
        dev, vk, owner.ObjectAccounting, entry.Spirv, "shader effect")
      try {
        pipe = VulkanPipelineFactory.CreateGraphics(
          dev, vk, owner.PipelineCache, owner.ObjectAccounting,
          owner.ResolveShaderModule(VulkanShaderId.ShaderEffectVert), frag, Layout(VulkanPipelineLayoutId.ShaderEffect), format,
          VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP, !entry.ReplacesBackdrop, FullColorWriteMask, nil)
      } finally {
        if frag != VkShaderModule.Null {
          vk.vkDestroyShaderModule(dev, frag, nil)
          owner.ObjectAccounting?.Release()
        }
      }
      return pipe
    } finally {
      lock pipelineGate {
        entry.Creating = false
        if pipe != VkPipeline.Null {
          entry.Pipeline = pipe
          SetCached(program, entry)
        } else { shaderEffectPipelines.Remove(entry) }
        creating--
        Monitor.PulseAll(pipelineGate)
      }
    }
  }

  internal func StampShaderEffectSubmission(progs List[ShaderProgram], serial uint64) {
    if disposed || serial == 0uL || progs.Count == 0 { return }
    lock pipelineGate {
      for p in progs {
        if let e = GetCached(p) && Object.ReferenceEquals(e.Owner, this) && !e.Evicted
          && serial > e.LastUseSerial { e.LastUseSerial = serial }
      }
    }
  }

  internal func CollectRetiredPipelines(doneSerial uint64) {
    lock pipelineGate {
      var i = retired.Count - 1
      while i >= 0 {
        let e = retired[i]
        if e.RetireSerial <= doneSerial {
          var p = e.Pipeline
          retired.RemoveAt(i)
          DestroyPipe(ref p)
        }
        i--
      }
    }
  }

  private func ReserveEffect(
    prog ShaderProgram, serial uint64, pinned bool) (VulkanShaderEffectPipelineEntry, bool) {
    let (spirv, dig, rep) = (prog.VulkanSpirv, prog.VulkanSpirvDigest, prog.ReplacesBackdrop)
    lock pipelineGate {
      while true {
        ObjectDisposedException.ThrowIf(disposed, "VulkanSharedPrimitiveFormatState")
        var hit VulkanShaderEffectPipelineEntry?
        if let c = GetCached(prog) && Object.ReferenceEquals(c.Owner, this) {
          if c.Evicted { SetCached(prog, nil) } else { hit = c }
        }
        if hit == nil {
          for e in shaderEffectPipelines {
            if e.ReplacesBackdrop == rep
              && MemoryExtensions.SequenceEqual[uint8](e.Digest.AsSpan(), dig.AsSpan())
              && MemoryExtensions.SequenceEqual[uint8](e.Spirv.AsSpan(), spirv.AsSpan()) {
              hit = e
              break
            }
          }
        }
        if let e = hit {
          if e.Creating || e.Pipeline == VkPipeline.Null {
            Monitor.Wait(pipelineGate)
            continue
          }
          Touch(e, serial, pinned)
          SetCached(prog, e)
          return (e, false)
        }
        if !pinned && !TryEvictUnpinned() {
          Monitor.Wait(pipelineGate)
          continue
        }
        let created = VulkanShaderEffectPipelineEntry(this, dig, spirv, rep, pinned)
        created.Creating = true
        Touch(created, serial, pinned)
        shaderEffectPipelines.Add(created)
        creating++
        return (created, true)
      }
    }
  }

  private func TryEvictUnpinned() bool {
    var (count, lru, low) = (0, -1, uint64.MaxValue)
    for i in 0 ... shaderEffectPipelines.Count {
      let c = shaderEffectPipelines[i]
      if c.Pinned { continue }
      count++
      if !c.Creating && c.Pipeline != VkPipeline.Null && c.AccessTick <= low {
        low = c.AccessTick
        lru = i
      }
    }
    if count < UnpinnedCap { return true }
    if lru < 0 { return false }
    let e = shaderEffectPipelines[lru]
    e.Evicted = true
    shaderEffectPipelines.RemoveAt(lru)
    retired.Add(VulkanRetiredPipelineEntry(e.Pipeline, e.LastUseSerial))
    return true
  }

  public func Dispose() {
    lock pipelineGate {
      if disposed { return }
      disposed = true
      while creating != 0 { Monitor.Wait(pipelineGate) }
      for r in retired {
        var p = r.Pipeline
        DestroyPipe(ref p)
      }
      retired.Clear()
      for e in shaderEffectPipelines {
        e.Evicted = true
        DestroyPipe(ref e.Pipeline)
      }
      shaderEffectPipelines.Clear()
      for i in 0 ... slots.Length { DestroyPipe(ref slots[i].Handle) }
    }
  }
}

internal unsafe sealed partial class VulkanSharedPrimitiveState : IDisposable {
  internal const ShaderEffectPushConstantBytes uint32 = 128u

  shared {
    private let ShaderFiles []string = []string{
      "analytic.vert.spv", "shader_effect.vert.spv", "batched_ui.vert.spv", "batched_ui.frag.spv",
      "batched_ui_fast.frag.spv", "batched_ui_flat.frag.spv", "batched_ui_flat_unclipped.frag.spv", "batched_ui_opaque.frag.spv", "batched_ui_opaque_grad.frag.spv", "batched_ui_shadow.frag.spv", "analytic_blend.frag.spv", "backdrop_blur.frag.spv",
      "backdrop_blur_fast.frag.spv", "path_band.vert.spv", "path_band_fast.frag.spv", "path_band.frag.spv",
      "path_stroke.frag.spv", "hb_gpu.vert.spv", "hb_gpu_draw.frag.spv",
      "hb_gpu_draw_fast.frag.spv", "hb_gpu_draw_unclipped.frag.spv", "hb_gpu_paint.frag.spv", "backdrop_mip.comp.spv",
    }
  }

  private let dev VkDevice
  private let vk VkDeviceDispatch
  private let cache VulkanPipelineCache
  private let images VulkanImageResources
  private let acc VulkanObjectAccounting?
  private let gen uint64
  private let formatStates []VulkanSharedPrimitiveFormatState? = [2]VulkanSharedPrimitiveFormatState?
  private let modules []VkShaderModule = [23]VkShaderModule
  private let descLayouts []VkDescriptorSetLayout = [9]VkDescriptorSetLayout
  private let pipeLayouts []VkPipelineLayout = [6]VkPipelineLayout
  private let lazyGate object = Object()
  private var mipPipe VkPipeline
  private var preparationThread Thread?
  private var prepStopped int32
  private var prepMaterialize bool
  private var disposed bool
  private var traceId string?
  private var traceBase int64 = -1L

  internal prop Device VkDevice { get -> dev }
  internal prop Dispatch VkDeviceDispatch { get -> vk }
  internal prop PipelineCache VulkanPipelineCache { get -> cache }
  internal prop ObjectAccounting VulkanObjectAccounting? { get -> acc }
  internal prop Generation uint64 { get -> gen }
  internal prop PipelineLayout VkPipelineLayout { get -> pipeLayouts[0] }
  internal prop BackdropMipPipelineLayout VkPipelineLayout { get -> pipeLayouts[4] }
  internal prop TextDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[0] }
  internal prop PrimitiveDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[1] }
  internal prop RecordBufferDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[2] }
  internal prop ClipDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[3] }
  internal prop EffectDataDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[4] }
  internal prop BackdropMipSampledDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[5] }
  internal prop BackdropMipStorageDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[6] }
  internal prop StrokeDescriptorSetLayout VkDescriptorSetLayout {
    get {
      EnsureOpen()
      return descLayouts[7]
    }
  }
  internal prop TextFrameDescriptorSetLayout VkDescriptorSetLayout { get -> descLayouts[8] }

  internal prop BackdropMipPipeline VkPipeline {
    get {
      lock lazyGate {
        EnsureOpen()
        if mipPipe == VkPipeline.Null {
          mipPipe = VulkanPipelineFactory.CreateCompute(
            dev, vk, cache, acc, ResolveShaderModule(VulkanShaderId.BackdropMipComp), pipeLayouts[4])
          traceId = nil
        }
        return mipPipe
      }
    }
  }

  internal func Layout(id VulkanPipelineLayoutId) VkPipelineLayout -> pipeLayouts[int32(id)]

  internal func ResolveShaderModule(id VulkanShaderId) VkShaderModule {
    let idx = int32(id)
    let cur = VkShaderModule(Volatile.Read(in Unsafe.As[VkShaderModule, uint64](ref modules[idx])))
    if cur != VkShaderModule.Null { return cur }
    lock lazyGate {
      EnsureOpen()
      if modules[idx] == VkShaderModule.Null {
        let file = ShaderFiles[idx]
        let code = VulkanShaderAssets.Read(file)
        if code.Length == 0 || (code.Length & 3) != 0 {
          throw InvalidDataException("Invalid SPIR-V artifact: " + file)
        }
        let mod = VulkanPipelineFactory.CreateShaderModule(dev, vk, acc, code, file)
        Volatile.Write(ref Unsafe.As[VkShaderModule, uint64](ref modules[idx]), mod.Raw)
        traceId = nil
      }
      return modules[idx]
    }
  }

  internal func ProfileResources(rec FrameRecorder) {
    if traceId == rec.TraceId && traceBase == rec.BaselineVersion { return }
    traceId = rec.TraceId
    traceBase = rec.BaselineVersion
    let devId = uint64(dev)
    for mod in modules {
      if mod == VkShaderModule.Null { continue }
      let id = rec.NativeResource(FrameResourceKind.Shader, devId, mod.Raw)
      rec.Resource(FrameResourceKind.Shader, id, VulkanDiagnosticEventIds.ResourceCreate, "shader.module", device: devId, baseline: true)
    }
    profilePipe(rec, devId, mipPipe)
    for s in formatStates { s?.ProfileResources(rec) }
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    nativePipelineCache VulkanPipelineCache, nativeImageResources VulkanImageResources,
    nativeGeneration uint64, nativeObjectAccounting VulkanObjectAccounting?) {
    if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null") }
    vkNotNull(nativeImageResources != nil && nativePipelineCache != nil, "nativeResources")
    vkRng(nativeGeneration != 0uL && nativeImageResources.Generation == nativeGeneration,
      "nativeGeneration")
    dev = nativeDevice
    vk = nativeDispatch
    cache = nativePipelineCache
    images = nativeImageResources
    acc = nativeObjectAccounting
    gen = nativeGeneration
    try { CreateLayouts() } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  private func CreateLayouts() {
    let v = uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT)
    let f = uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT)
    let c = uint32(VkConstants.VK_SHADER_STAGE_COMPUTE_BIT)
    let ssbo = VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER
    for s in [](int32, VkDescriptorType, uint32){
      (0, VkConstants.VK_DESCRIPTOR_TYPE_UNIFORM_TEXEL_BUFFER, f), (2, ssbo, v | f), (4, ssbo, f), (7, ssbo, f),
      (5, VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, c), (6, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, c),
    } {
      descLayouts[s.Item1] =
        VulkanDescriptorFactory.CreateSingleBindingLayout(dev, vk, acc, s.Item2, s.Item3)
    }
    for m in [](int32, []VulkanDescriptorBindingSpec){
      (1, []VulkanDescriptorBindingSpec{
        VulkanDescriptorBindingSpec(ssbo, v | f), VulkanDescriptorBindingSpec(ssbo, v),
        VulkanDescriptorBindingSpec(ssbo, v),
      }),
      (3, []VulkanDescriptorBindingSpec{
        VulkanDescriptorBindingSpec(ssbo, f), VulkanDescriptorBindingSpec(ssbo, f),
      }),
      (8, []VulkanDescriptorBindingSpec{
        VulkanDescriptorBindingSpec(ssbo, v), VulkanDescriptorBindingSpec(ssbo, v),
      }),
    } {
      descLayouts[m.Item1] = VulkanDescriptorFactory.CreateLayout(
        dev, vk, acc, ReadOnlySpan[VulkanDescriptorBindingSpec](m.Item2))
    }
    let samp = images.DescriptorSetLayout
    vkCheck(samp != VkDescriptorSetLayout.Null, "Vulkan sampled image descriptor layout unavailable")
    let d = descLayouts
    for p in [](VulkanPipelineLayoutId, []VkDescriptorSetLayout, uint32, uint32){
      (VulkanPipelineLayoutId.Primitive, []VkDescriptorSetLayout{samp, d[3], d[1], d[7]},
        v, uint32(Unsafe.SizeOf[BatchedPrimitivePassConstants]())),
      (VulkanPipelineLayoutId.Blend, []VkDescriptorSetLayout{samp, samp, d[2], d[3]}, 0u, 0u),
      (VulkanPipelineLayoutId.ShaderEffect, []VkDescriptorSetLayout{samp, samp, d[4], d[2]}, f, ShaderEffectPushConstantBytes),
      (VulkanPipelineLayoutId.BackdropBlur, []VkDescriptorSetLayout{samp, d[3], d[2]},
        f, uint32(Unsafe.SizeOf[BackdropBlurPushConstants]())),
      (VulkanPipelineLayoutId.BackdropMip, []VkDescriptorSetLayout{d[5], d[6]},
        c, uint32(Unsafe.SizeOf[BackdropMipPushConstants]())),
      (VulkanPipelineLayoutId.Text, []VkDescriptorSetLayout{d[0], d[3], d[8]},
        v, uint32(Unsafe.SizeOf[HbGpuTextFrameConstants]())),
    } {
      pipeLayouts[int32(p.Item1)] = VulkanPipelineFactory.CreateLayout(
        dev, vk, acc, ReadOnlySpan[VkDescriptorSetLayout](p.Item2), p.Item3, p.Item4)
    }
  }

  internal func Collect(doneSerial uint64) {
    if !disposed { for s in formatStates { s?.CollectRetiredPipelines(doneSerial) } }
  }

  internal func PipelinesFor(fmt VkFormat) VulkanSharedPrimitiveFormatState {
    EnsureOpen()
    let slot = if fmt == VkConstants.VK_FORMAT_R8G8B8A8_UNORM { 0 }
      else if fmt == VkConstants.VK_FORMAT_B8G8R8A8_UNORM { 1 }
      else { throw ArgumentException("Vulkan primitive pipeline requires UNORM RGBA", "targetFormat") }
    if let cur = formatStates[slot] { return cur }
    let created = VulkanSharedPrimitiveFormatState(this, fmt)
    formatStates[slot] = created
    return created
  }

  internal func PreparePipelinesAfterPresent(materialize bool, fmt VkFormat) {
    EnsureOpen()
    if preparationThread != nil { return }
    prepMaterialize = materialize
    let _ = PipelinesFor(fmt)
    let t = Thread(() -> { PreparePipelines() })
    t.IsBackground = true
    t.Priority = ThreadPriority.BelowNormal
    preparationThread = t
    t.Start()
  }

  private func PreparePipelines() {
    vkIgnore(() -> {
      if prepMaterialize {
        for s in formatStates {
          if Volatile.Read(in prepStopped) != 0 { return }
          s?.MaterializePipelines()
        }
      }
      if Volatile.Read(in prepStopped) != 0 { return }
      cache.Persist()
      if OperatingSystem.IsLinux() {
        let prog = NativeLibrary.GetMainProgramHandle()
        if NativeLibrary.TryGetExport(prog, "gnu_get_libc_version", out _)
          && NativeLibrary.TryGetExport(prog, "malloc_trim", out var addr) {
          if let trim = addr as (unmanaged[Cdecl](nuint) -> int32)? { let _ = trim(nuint(0)) }
        }
      }
    })
  }

  internal func StopPipelinePreparation() {
    Volatile.Write(ref prepStopped, 1)
    for s in formatStates { s?.StopPreparation() }
    preparationThread?.Join()
  }

  private func DestroyArr[H any](arr []H, zero H, destroy Action[H]) {
    for i in 0 ... arr.Length {
      if EqualityComparer[H].Default.Equals(arr[i], zero) { continue }
      destroy(arr[i])
      acc?.Release()
      arr[i] = zero
    }
  }

  public func Dispose() {
    if disposed { return }
    StopPipelinePreparation()
    disposed = true
    for i in 0 ... formatStates.Length {
      formatStates[i]?.Dispose()
      formatStates[i] = nil
    }
    vkDestroyTraced(dev, FrameResourceKind.Pipeline, "pipeline.destroy", acc,
      ref mipPipe, VkPipeline.Null, mipPipe.Raw, (x) -> { vk.vkDestroyPipeline(dev, x, nil) })
    DestroyArr(pipeLayouts, VkPipelineLayout.Null, (x) -> { vk.vkDestroyPipelineLayout(dev, x, nil) })
    DestroyArr(descLayouts, VkDescriptorSetLayout.Null,
      (x) -> { vk.vkDestroyDescriptorSetLayout(dev, x, nil) })
    for i in 0 ... modules.Length {
      vkDestroyTraced(dev, FrameResourceKind.Shader, "shader.destroy", acc,
        ref modules[i], VkShaderModule.Null, modules[i].Raw,
        (x) -> { vk.vkDestroyShaderModule(dev, x, nil) })
    }
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanSharedPrimitiveState")
}
