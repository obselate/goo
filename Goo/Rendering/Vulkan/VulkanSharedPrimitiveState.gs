package Goo

import System
import System.Collections.Generic
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading

internal unsafe class VulkanNativeHandleDestroyer {
  shared {
    internal func DestroyPipeline(
      device VkDevice,
      destroyPipeline unmanaged[Cdecl](VkDevice, VkPipeline, *VkAllocationCallbacks) -> void,
      objectAccounting VulkanObjectAccounting?,
      ref pipeline VkPipeline) {
        if pipeline == VkPipeline.Null { return }
        destroyPipeline(device, pipeline, nil)
        if let recorder = FrameRecorder.Current {
          recorder.Resource(FrameResourceKind.Pipeline,
            recorder.NativeResource(FrameResourceKind.Pipeline, uint64(device), pipeline.Raw, remove: true),
            VulkanDiagnosticEventIds.PipelineDestroy, "pipeline.destroy", device: uint64(device))
        }
        objectAccounting?.Release()
        pipeline = VkPipeline.Null
      }

    internal func DestroyPipelineLayout(
      device VkDevice,
      destroyPipelineLayout unmanaged[Cdecl](VkDevice, VkPipelineLayout, *VkAllocationCallbacks) -> void,
      objectAccounting VulkanObjectAccounting?,
      ref layout VkPipelineLayout) {
        if layout == VkPipelineLayout.Null { return }
        destroyPipelineLayout(device, layout, nil)
        objectAccounting?.Release()
        layout = VkPipelineLayout.Null
      }

    internal func DestroyDescriptorSetLayout(
      device VkDevice,
      destroyDescriptorSetLayout unmanaged[Cdecl](VkDevice, VkDescriptorSetLayout, *VkAllocationCallbacks) -> void,
      objectAccounting VulkanObjectAccounting?,
      ref layout VkDescriptorSetLayout) {
        if layout == VkDescriptorSetLayout.Null { return }
        destroyDescriptorSetLayout(device, layout, nil)
        objectAccounting?.Release()
        layout = VkDescriptorSetLayout.Null
      }

    internal func DestroyShaderModule(
      device VkDevice,
      destroyShaderModule unmanaged[Cdecl](VkDevice, VkShaderModule, *VkAllocationCallbacks) -> void,
      objectAccounting VulkanObjectAccounting?,
      ref module VkShaderModule) {
        if module == VkShaderModule.Null { return }
        destroyShaderModule(device, module, nil)
        if let recorder = FrameRecorder.Current {
          recorder.Resource(FrameResourceKind.Shader,
            recorder.NativeResource(FrameResourceKind.Shader, uint64(device), module.Raw, remove: true),
            VulkanDiagnosticEventIds.PipelineDestroy, "shader.destroy", device: uint64(device))
        }
        objectAccounting?.Release()
        module = VkShaderModule.Null
      }
  }
}

internal enum VulkanShaderId {
  AnalyticVert;
  ShaderEffectVert;
  BatchedUiVert;
  BatchedUiFrag;
  BatchedUiFastFrag;
  BlendFrag;
  BackdropBlurFrag;
  PathVert;
  PathFrag;
  PathStrokeFrag;
  TextVert;
  TextFrag;
  TextFastFrag;
  TextPaintFrag;
  BackdropMipComp;
}

internal enum VulkanDescriptorLayoutId {
  Text;
  Primitive;
  RecordBuffer;
  Clip;
  EffectData;
  BackdropMipSampled;
  BackdropMipStorage;
  Stroke;
}

internal enum VulkanPipelineLayoutId {
  Primitive;
  Blend;
  ShaderEffect;
  BackdropBlur;
  BackdropMip;
  Text;
}

internal enum VulkanBuiltInPipeline {
  TextFast;
  BatchedUiFast;
  Text;
  BatchedUi;
  Blend;
  BlendReplace;
  BackdropBlur;
  Path;
  PathStroke;
  TextPaint;
}

internal data struct VulkanGraphicsPipelineSpec(
  Vertex VulkanShaderId,
  Fragment VulkanShaderId,
  Layout VulkanPipelineLayoutId,
  TriangleStrip bool,
  BlendEnabled bool,
  Warmup bool
) { }

internal struct VulkanPipelineSlot {
  internal var Handle VkPipeline
  internal var Creating bool
}

internal data struct VulkanRetiredPipelineEntry(
  Pipeline VkPipeline,
  RetireSerial uint64
) { }

internal sealed class VulkanShaderEffectPipelineEntry {
  internal let Owner VulkanSharedPrimitiveFormatState
  internal let Digest []uint8
  internal let Spirv []uint8
  internal let ReplacesBackdrop bool
  internal var Pinned bool
  internal var Pipeline VkPipeline
  internal var LastUseSerial uint64
  internal var AccessTick uint64
  internal var Creating bool
  internal var Evicted bool

  internal init(
    owner VulkanSharedPrimitiveFormatState,
    digest []uint8,
    spirv []uint8,
    replacesBackdrop bool,
    pinned bool
  ) {
    Owner = owner
    Digest = digest
    Spirv = spirv
    ReplacesBackdrop = replacesBackdrop
    Pinned = pinned
  }
}

internal unsafe sealed partial class VulkanSharedPrimitiveFormatState : IDisposable {
  private const UnpinnedShaderEffectCapacity int32 = 64
  private const InitialShaderEffectCapacity int32 = 16
  private const InitialRetiredPipelineCapacity int32 = 8
  private const BuiltInPipelineCount int32 = 10

  shared {
    private let PipelineSpecs []VulkanGraphicsPipelineSpec = []VulkanGraphicsPipelineSpec{
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextFastFrag, VulkanPipelineLayoutId.Text, false, true, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiFastFrag, VulkanPipelineLayoutId.Primitive, true, true, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextFrag, VulkanPipelineLayoutId.Text, false, true, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.BatchedUiVert, VulkanShaderId.BatchedUiFrag, VulkanPipelineLayoutId.Primitive, true, true, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BlendFrag, VulkanPipelineLayoutId.Blend, true, true, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BlendFrag, VulkanPipelineLayoutId.Blend, true, false, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.AnalyticVert, VulkanShaderId.BackdropBlurFrag, VulkanPipelineLayoutId.BackdropBlur, true, false, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.PathVert, VulkanShaderId.PathFrag, VulkanPipelineLayoutId.Primitive, true, true, true),
      VulkanGraphicsPipelineSpec(VulkanShaderId.PathVert, VulkanShaderId.PathStrokeFrag, VulkanPipelineLayoutId.Primitive, true, true, false),
      VulkanGraphicsPipelineSpec(VulkanShaderId.TextVert, VulkanShaderId.TextPaintFrag, VulkanPipelineLayoutId.Text, false, true, true),
    }

    internal let FullColorWriteMask uint32 =
      uint32(VkConstants.VK_COLOR_COMPONENT_R_BIT)
      | uint32(VkConstants.VK_COLOR_COMPONENT_G_BIT)
      | uint32(VkConstants.VK_COLOR_COMPONENT_B_BIT)
      | uint32(VkConstants.VK_COLOR_COMPONENT_A_BIT)
  }

  private let owner VulkanSharedPrimitiveState
  private let format VkFormat
  private let isRgba bool
  private let pipelineGate object = Object()
  private let shaderEffectPipelines List[VulkanShaderEffectPipelineEntry] = List[VulkanShaderEffectPipelineEntry](InitialShaderEffectCapacity)
  private let retiredPipelines List[VulkanRetiredPipelineEntry] = List[VulkanRetiredPipelineEntry](InitialRetiredPipelineCapacity)
  private let slots []VulkanPipelineSlot = [BuiltInPipelineCount]VulkanPipelineSlot
  private var activePipelineCreations int32
  private var preparationStopped int32
  private var nextAccessTick uint64
  private var shaderEffectReadyCount int32
  private var disposed bool

  internal prop Format VkFormat { get -> format }
  internal prop PipelineLayout VkPipelineLayout { get -> owner.Layout(VulkanPipelineLayoutId.Primitive) }
  internal prop BlendPipelineLayout VkPipelineLayout { get -> owner.Layout(VulkanPipelineLayoutId.Blend) }
  internal prop ShaderEffectPipelineLayout VkPipelineLayout { get -> owner.Layout(VulkanPipelineLayoutId.ShaderEffect) }
  internal prop BackdropBlurPipelineLayout VkPipelineLayout { get -> owner.Layout(VulkanPipelineLayoutId.BackdropBlur) }
  internal prop TextPipelineLayout VkPipelineLayout { get -> owner.Layout(VulkanPipelineLayoutId.Text) }

  internal prop BatchedUiPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.BatchedUi) }
  internal prop BatchedUiFastPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.BatchedUiFast) }
  internal prop BlendPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.Blend) }
  internal prop BlendReplacePipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.BlendReplace) }
  internal prop BackdropBlurPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.BackdropBlur) }
  internal prop PathPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.Path) }
  internal prop PathStrokePipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.PathStroke) }
  internal prop TextPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.Text) }
  internal prop TextFastPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.TextFast) }
  internal prop TextPaintPipeline VkPipeline { get -> ResolvePipeline(VulkanBuiltInPipeline.TextPaint) }

  internal prop RetiredPipelineCount int32 {
    get {
      lock (pipelineGate) { return retiredPipelines.Count }
    }
  }

  internal init(owner VulkanSharedPrimitiveState, targetFormat VkFormat) {
    if targetFormat != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
      && targetFormat != VkConstants.VK_FORMAT_B8G8R8A8_UNORM {
      throw ArgumentException("Vulkan primitive pipeline requires a UNORM RGBA target", "targetFormat")
    }
    this.owner = owner
    format = targetFormat
    isRgba = targetFormat == VkConstants.VK_FORMAT_R8G8B8A8_UNORM
  }

  internal func ProfileResources(recorder FrameRecorder) {
    let devId = uint64(owner.Device)
    lock pipelineGate {
      for i in 0 ... slots.Length {
        let handle = slots[i].Handle
        recorder.Resource(FrameResourceKind.Pipeline,
          recorder.NativeResource(FrameResourceKind.Pipeline, devId, handle.Raw),
          VulkanDiagnosticEventIds.PipelineCreate, "pipeline", device: devId, baseline: true)
      }
      for entry in shaderEffectPipelines {
        recorder.Resource(FrameResourceKind.Pipeline,
          recorder.NativeResource(FrameResourceKind.Pipeline, devId, entry.Pipeline.Raw),
          VulkanDiagnosticEventIds.PipelineCreate, "pipeline", device: devId, baseline: true)
      }
    }
  }

  internal func StopPreparation() {
    Volatile.Write(ref preparationStopped, 1)
  }

  internal func MaterializePipelines() {
    for i in 0 ... PipelineSpecs.Length {
      if Volatile.Read(in preparationStopped) != 0 { return }
      if PipelineSpecs[i].Warmup {
        let _ = ResolvePipeline(VulkanBuiltInPipeline(i))
      }
    }
  }

  private func ResolvePipeline(kind VulkanBuiltInPipeline) VkPipeline {
    let slotIndex = int32(kind)
    let existing = VkPipeline(Volatile.Read(in Unsafe.As[VkPipeline, uint64](ref slots[slotIndex].Handle)))
    if !existing.IsNull { return existing }
    lock (pipelineGate) {
      while slots[slotIndex].Creating { Monitor.Wait(pipelineGate) }
      if disposed { throw ObjectDisposedException("VulkanSharedPrimitiveFormatState") }
      if !slots[slotIndex].Handle.IsNull { return slots[slotIndex].Handle }
      slots[slotIndex].Creating = true
      activePipelineCreations++
    }
    var created VkPipeline
    try {
      let spec = PipelineSpecs[slotIndex]
      let topology = if spec.TriangleStrip {
        VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP
      } else {
        VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST
      }
      created = VulkanPipelineFactory.CreateGraphics(
        owner.Device, owner.Dispatch, owner.PipelineCache, owner.ObjectAccounting,
        owner.ResolveShaderModule(spec.Vertex), owner.ResolveShaderModule(spec.Fragment),
        owner.Layout(spec.Layout), format, topology, spec.BlendEnabled, FullColorWriteMask, nil)
      return created
    } finally {
      lock (pipelineGate) {
        Volatile.Write(ref Unsafe.As[VkPipeline, uint64](ref slots[slotIndex].Handle), created.Raw)
        slots[slotIndex].Creating = false
        activePipelineCreations--
        Monitor.PulseAll(pipelineGate)
      }
    }
  }

  private func CachedEntry(program ShaderEffectProgram) VulkanShaderEffectPipelineEntry? ->
    if isRgba { program.CachedRgbaPipelineEntry } else { program.CachedBgraPipelineEntry }

  private func SetCachedEntry(program ShaderEffectProgram, entry VulkanShaderEffectPipelineEntry?) {
    if isRgba {
      program.CachedRgbaPipelineEntry = entry
    } else {
      program.CachedBgraPipelineEntry = entry
    }
  }

  private func TouchEntry(entry VulkanShaderEffectPipelineEntry, inFlightSerial uint64, pinned bool) {
    nextAccessTick++
    entry.AccessTick = nextAccessTick
    if pinned { entry.Pinned = true }
    if inFlightSerial > entry.LastUseSerial { entry.LastUseSerial = inFlightSerial }
  }

  internal func ResolveShaderEffectPipeline(
    effect ShaderEffect,
    inFlightSerial uint64 = 0uL,
    pinned bool = false
  ) VkPipeline -> ResolveShaderEffectPipeline(effect.Program, inFlightSerial, pinned)

  internal func ResolveShaderEffectPipeline(
    program ShaderEffectProgram,
    inFlightSerial uint64 = 0uL,
    pinned bool = false
  ) VkPipeline {
    if disposed { throw ObjectDisposedException("VulkanSharedPrimitiveFormatState") }
    let effectivePinned = pinned || program.IsBuiltIn
    lock (pipelineGate) {
      if let existing = CachedEntry(program) && Object.ReferenceEquals(existing.Owner, this) {
        if !existing.Evicted && !existing.Creating && existing.Pipeline != VkPipeline.Null {
          TouchEntry(existing, inFlightSerial, effectivePinned)
          return existing.Pipeline
        }
        if existing.Evicted { SetCachedEntry(program, nil) }
      }
    }
    let (entry, create) = ReserveShaderEffectPipeline(program, inFlightSerial, effectivePinned)
    if !create { return entry.Pipeline }
    var created VkPipeline
    try {
      created = CreateShaderEffectPipeline(entry)
      return created
    } finally {
      lock (pipelineGate) {
        entry.Creating = false
        if created != VkPipeline.Null {
          entry.Pipeline = created
          shaderEffectReadyCount++
          SetCachedEntry(program, entry)
        } else {
          shaderEffectPipelines.Remove(entry)
        }
        activePipelineCreations--
        Monitor.PulseAll(pipelineGate)
      }
    }
  }

  internal func StampShaderEffectSubmission(programs List[ShaderEffectProgram], submissionSerial uint64) {
    if disposed || submissionSerial == 0uL || programs.Count == 0 { return }
    lock (pipelineGate) {
      for program in programs {
        if let entry = CachedEntry(program) && Object.ReferenceEquals(entry.Owner, this) && !entry.Evicted {
          if submissionSerial > entry.LastUseSerial { entry.LastUseSerial = submissionSerial }
        }
      }
    }
  }

  internal func CollectRetiredPipelines(completedSubmissionSerial uint64) {
    lock (pipelineGate) {
      var index = retiredPipelines.Count - 1
      while index >= 0 {
        let entry = retiredPipelines[index]
        if entry.RetireSerial <= completedSubmissionSerial {
          var pipeline = entry.Pipeline
          retiredPipelines.RemoveAt(index)
          VulkanNativeHandleDestroyer.DestroyPipeline(
            owner.Device, owner.Dispatch.vkDestroyPipeline, owner.ObjectAccounting, ref pipeline)
        }
        index--
      }
    }
  }

  private func ReserveShaderEffectPipeline(
    program ShaderEffectProgram,
    inFlightSerial uint64,
    pinned bool
  ) (VulkanShaderEffectPipelineEntry, bool) {
    let spirv = program.VulkanSpirv
    let digest = program.VulkanSpirvDigest
    let replacesBackdrop = program.ReplacesBackdrop
    lock (pipelineGate) {
      while true {
        if disposed { throw ObjectDisposedException("VulkanSharedPrimitiveFormatState") }
        if let cached = CachedEntry(program) && Object.ReferenceEquals(cached.Owner, this) {
          if cached.Evicted {
            SetCachedEntry(program, nil)
          } else if cached.Creating || cached.Pipeline == VkPipeline.Null {
            Monitor.Wait(pipelineGate)
            continue
          } else {
            TouchEntry(cached, inFlightSerial, pinned)
            return (cached, false)
          }
        }
        var matched VulkanShaderEffectPipelineEntry?
        for entry in shaderEffectPipelines {
          if entry.ReplacesBackdrop == replacesBackdrop
            && BytesEqual(entry.Digest, digest) && BytesEqual(entry.Spirv, spirv) {
            matched = entry
            break
          }
        }
        if let entry = matched {
          if entry.Creating || entry.Pipeline == VkPipeline.Null {
            Monitor.Wait(pipelineGate)
            continue
          }
          TouchEntry(entry, inFlightSerial, pinned)
          SetCachedEntry(program, entry)
          return (entry, false)
        }
        if !pinned && !TryEvictUnpinnedIfFull() {
          Monitor.Wait(pipelineGate)
          continue
        }
        let created = VulkanShaderEffectPipelineEntry(this, digest, spirv, replacesBackdrop, pinned)
        created.Creating = true
        TouchEntry(created, inFlightSerial, pinned)
        shaderEffectPipelines.Add(created)
        activePipelineCreations++
        return (created, true)
      }
    }
  }

  private func TryEvictUnpinnedIfFull() bool {
    var unpinnedCount int32 = 0
    var lruIndex int32 = -1
    var lowestTick = uint64.MaxValue
    for idx in 0 ... shaderEffectPipelines.Count {
      let candidate = shaderEffectPipelines[idx]
      if candidate.Pinned { continue }
      unpinnedCount++
      if !candidate.Creating && candidate.Pipeline != VkPipeline.Null && candidate.AccessTick <= lowestTick {
        lowestTick = candidate.AccessTick
        lruIndex = idx
      }
    }
    if unpinnedCount < UnpinnedShaderEffectCapacity { return true }
    if lruIndex < 0 { return false }
    let evicted = shaderEffectPipelines[lruIndex]
    evicted.Evicted = true
    shaderEffectPipelines.RemoveAt(lruIndex)
    retiredPipelines.Add(VulkanRetiredPipelineEntry(evicted.Pipeline, evicted.LastUseSerial))
    shaderEffectReadyCount--
    return true
  }

  private func CreateShaderEffectPipeline(entry VulkanShaderEffectPipelineEntry) VkPipeline {
    var fragmentModule = VulkanPipelineFactory.CreateShaderModule(
      owner.Device, owner.Dispatch, owner.ObjectAccounting, entry.Spirv, "shader effect")
    try {
      return VulkanPipelineFactory.CreateGraphics(
        owner.Device, owner.Dispatch, owner.PipelineCache, owner.ObjectAccounting,
        owner.ResolveShaderModule(VulkanShaderId.ShaderEffectVert), fragmentModule,
        ShaderEffectPipelineLayout, format, VkConstants.VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP,
        !entry.ReplacesBackdrop, FullColorWriteMask, vertexSpecialization: nil)
    } finally {
      VulkanNativeHandleDestroyer.DestroyShaderModule(
        owner.Device, owner.Dispatch.vkDestroyShaderModule, owner.ObjectAccounting, ref fragmentModule)
    }
  }

  private func BytesEqual(left []uint8, right []uint8) bool ->
    MemoryExtensions.SequenceEqual[uint8](left.AsSpan(), right.AsSpan())

  public func Dispose() {
    lock (pipelineGate) {
      if disposed { return }
      disposed = true
      while activePipelineCreations != 0 { Monitor.Wait(pipelineGate) }
      DestroyPipelines()
    }
  }

  private func DestroyPipelines() {
    let dev = owner.Device
    let destroy = owner.Dispatch.vkDestroyPipeline
    let accounting = owner.ObjectAccounting
    for retired in retiredPipelines {
      var pipeline = retired.Pipeline
      VulkanNativeHandleDestroyer.DestroyPipeline(dev, destroy, accounting, ref pipeline)
    }
    retiredPipelines.Clear()
    for entry in shaderEffectPipelines {
      entry.Evicted = true
      if entry.Pipeline != VkPipeline.Null {
        var pipeline = entry.Pipeline
        VulkanNativeHandleDestroyer.DestroyPipeline(dev, destroy, accounting, ref pipeline)
        entry.Pipeline = VkPipeline.Null
      }
    }
    shaderEffectPipelines.Clear()
    shaderEffectReadyCount = 0
    for i in 0 ... slots.Length {
      VulkanNativeHandleDestroyer.DestroyPipeline(dev, destroy, accounting, ref slots[i].Handle)
    }
  }

  deinit {
    Dispose()
  }
}

internal unsafe sealed partial class VulkanSharedPrimitiveState : IDisposable {
  private const FormatCapacity int32 = 2
  private const ShaderModuleCount int32 = 15
  private const DescriptorLayoutCount int32 = 8
  private const PipelineLayoutCount int32 = 6
  internal const ShaderEffectPushConstantBytes uint32 = 128u

  shared {
    private let ShaderFiles []string = []string{
      "analytic.vert.spv",
      "shader_effect.vert.spv",
      "batched_ui.vert.spv",
      "batched_ui.frag.spv",
      "batched_ui_fast.frag.spv",
      "analytic_blend.frag.spv",
      "backdrop_blur.frag.spv",
      "path_band.vert.spv",
      "path_band.frag.spv",
      "path_stroke.frag.spv",
      "hb_gpu.vert.spv",
      "hb_gpu_draw.frag.spv",
      "hb_gpu_draw_fast.frag.spv",
      "hb_gpu_paint.frag.spv",
      "backdrop_mip.comp.spv",
    }

    private let EagerShaderCount int32 = 14
  }

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let pipelineCache VulkanPipelineCache
  private let imageResources VulkanImageResources
  private let objectAccounting VulkanObjectAccounting?
  private let generation uint64
  private let formatStates []VulkanSharedPrimitiveFormatState? = [FormatCapacity]VulkanSharedPrimitiveFormatState?
  private let modules []VkShaderModule = [ShaderModuleCount]VkShaderModule
  private let descriptorLayouts []VkDescriptorSetLayout = [DescriptorLayoutCount]VkDescriptorSetLayout
  private let pipelineLayouts []VkPipelineLayout = [PipelineLayoutCount]VkPipelineLayout
  private let lazyResourceGate object = Object()
  private var backdropMipPipeline VkPipeline
  private var preparationThread Thread?
  private var preparationStopped int32
  private var materializePrimitivesOnPrepare bool
  private var disposed bool
  private var profileTraceId string?
  private var profileBaseline int64 = -1L

  internal prop Device VkDevice { get -> device }
  internal prop Dispatch VkDeviceDispatch { get -> dispatch }
  internal prop PipelineCache VulkanPipelineCache { get -> pipelineCache }
  internal prop ObjectAccounting VulkanObjectAccounting? { get -> objectAccounting }
  internal prop Generation uint64 { get -> generation }
  internal prop PipelineLayout VkPipelineLayout { get -> Layout(VulkanPipelineLayoutId.Primitive) }
  internal prop BackdropMipSampledDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.BackdropMipSampled) }
  internal prop BackdropMipStorageDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.BackdropMipStorage) }
  internal prop BackdropMipPipelineLayout VkPipelineLayout { get -> Layout(VulkanPipelineLayoutId.BackdropMip) }
  internal prop PrimitiveDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.Primitive) }
  internal prop RecordBufferDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.RecordBuffer) }
  internal prop EffectDataDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.EffectData) }
  internal prop TextDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.Text) }
  internal prop ClipDescriptorSetLayout VkDescriptorSetLayout { get -> DescriptorLayout(VulkanDescriptorLayoutId.Clip) }
  internal prop StrokeDescriptorSetLayout VkDescriptorSetLayout {
    get {
      EnsureOpen()
      return DescriptorLayout(VulkanDescriptorLayoutId.Stroke)
    }
  }

  internal prop BackdropMipPipeline VkPipeline {
    get {
      lock (lazyResourceGate) {
        EnsureOpen()
        if backdropMipPipeline == VkPipeline.Null {
          backdropMipPipeline = VulkanPipelineFactory.CreateCompute(
            device, dispatch, pipelineCache, objectAccounting,
            ResolveShaderModule(VulkanShaderId.BackdropMipComp),
            Layout(VulkanPipelineLayoutId.BackdropMip))
          profileTraceId = nil
        }
        return backdropMipPipeline
      }
    }
  }

  internal func Layout(id VulkanPipelineLayoutId) VkPipelineLayout -> pipelineLayouts[int32(id)]
  private func DescriptorLayout(id VulkanDescriptorLayoutId) VkDescriptorSetLayout -> descriptorLayouts[int32(id)]

  internal func ResolveShaderModule(id VulkanShaderId) VkShaderModule {
    let idx = int32(id)
    let existing = VkShaderModule(Volatile.Read(in Unsafe.As[VkShaderModule, uint64](ref modules[idx])))
    if existing != VkShaderModule.Null { return existing }
    lock (lazyResourceGate) {
      EnsureOpen()
      if modules[idx] == VkShaderModule.Null {
        let file = ShaderFiles[idx]
        let created = CreateShaderModule(LoadShaderCode(file), file)
        Volatile.Write(ref Unsafe.As[VkShaderModule, uint64](ref modules[idx]), created.Raw)
        profileTraceId = nil
      }
      return modules[idx]
    }
  }

  internal func ProfileResources(recorder FrameRecorder) {
    if profileTraceId == recorder.TraceId && profileBaseline == recorder.BaselineVersion { return }
    profileTraceId = recorder.TraceId
    profileBaseline = recorder.BaselineVersion
    let devId = uint64(device)
    for i in 0 ... modules.Length {
      let module = modules[i]
      recorder.Resource(FrameResourceKind.Shader,
        recorder.NativeResource(FrameResourceKind.Shader, devId, module.Raw),
        VulkanDiagnosticEventIds.ResourceCreate, "shader.module", device: devId, baseline: true)
    }
    recorder.Resource(FrameResourceKind.Pipeline,
      recorder.NativeResource(FrameResourceKind.Pipeline, devId, backdropMipPipeline.Raw),
      VulkanDiagnosticEventIds.PipelineCreate, "pipeline", device: devId, baseline: true)
    for state in formatStates { state?.ProfileResources(recorder) }
  }

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativePipelineCache VulkanPipelineCache,
    nativeImageResources VulkanImageResources,
    nativeGeneration uint64,
    nativeObjectAccounting VulkanObjectAccounting?) {
      if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
      if nativeImageResources == nil { throw ArgumentNullException("nativeImageResources") }
      if nativePipelineCache == nil { throw ArgumentNullException("nativePipelineCache") }
      if nativeGeneration == 0uL || nativeImageResources.Generation != nativeGeneration {
        throw ArgumentOutOfRangeException("nativeGeneration")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      pipelineCache = nativePipelineCache
      imageResources = nativeImageResources
      objectAccounting = nativeObjectAccounting
      generation = nativeGeneration
      try {
        for i in 0 ... EagerShaderCount {
          if i == int32(VulkanShaderId.PathStrokeFrag) { continue }
          let file = ShaderFiles[i]
          modules[i] = CreateShaderModule(LoadShaderCode(file), file)
        }
        CreateDescriptorSetLayouts()
        CreatePipelineLayouts()
      } catch (error Exception) {
        Dispose()
        rethrow
      }
    }

  private func CreateDescriptorSetLayouts() {
    let vert = uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT)
    let frag = uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT)
    let vertFrag = vert | frag
    let comp = uint32(VkConstants.VK_SHADER_STAGE_COMPUTE_BIT)
    descriptorLayouts[int32(VulkanDescriptorLayoutId.Text)] = VulkanDescriptorFactory.CreateSingleBindingLayout(
      device, dispatch, objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_UNIFORM_TEXEL_BUFFER, frag)
    descriptorLayouts[int32(VulkanDescriptorLayoutId.Primitive)] = VulkanDescriptorFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VulkanDescriptorBindingSpec]([]VulkanDescriptorBindingSpec{
        VulkanDescriptorBindingSpec(VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, vertFrag),
        VulkanDescriptorBindingSpec(VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, vert),
        VulkanDescriptorBindingSpec(VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, vert),
      }))
    descriptorLayouts[int32(VulkanDescriptorLayoutId.RecordBuffer)] = VulkanDescriptorFactory.CreateSingleBindingLayout(
      device, dispatch, objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, vertFrag)
    descriptorLayouts[int32(VulkanDescriptorLayoutId.Clip)] = VulkanDescriptorFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VulkanDescriptorBindingSpec]([]VulkanDescriptorBindingSpec{
        VulkanDescriptorBindingSpec(VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, frag),
        VulkanDescriptorBindingSpec(VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, frag),
      }))
    descriptorLayouts[int32(VulkanDescriptorLayoutId.EffectData)] = VulkanDescriptorFactory.CreateSingleBindingLayout(
      device, dispatch, objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, frag)
    descriptorLayouts[int32(VulkanDescriptorLayoutId.BackdropMipSampled)] = VulkanDescriptorFactory.CreateSingleBindingLayout(
      device, dispatch, objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, comp)
    descriptorLayouts[int32(VulkanDescriptorLayoutId.BackdropMipStorage)] = VulkanDescriptorFactory.CreateSingleBindingLayout(
      device, dispatch, objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, comp)
    descriptorLayouts[int32(VulkanDescriptorLayoutId.Stroke)] = VulkanDescriptorFactory.CreateSingleBindingLayout(
      device, dispatch, objectAccounting, VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, frag)
  }

  private func CreatePipelineLayouts() {
    let sampled = imageResources.DescriptorSetLayout
    if sampled == VkDescriptorSetLayout.Null {
      throw InvalidOperationException("Vulkan sampled image descriptor layout is unavailable")
    }
    let clip = DescriptorLayout(VulkanDescriptorLayoutId.Clip)
    let primitive = DescriptorLayout(VulkanDescriptorLayoutId.Primitive)
    let recordBuffer = DescriptorLayout(VulkanDescriptorLayoutId.RecordBuffer)
    let effectData = DescriptorLayout(VulkanDescriptorLayoutId.EffectData)
    let stroke = DescriptorLayout(VulkanDescriptorLayoutId.Stroke)
    let text = DescriptorLayout(VulkanDescriptorLayoutId.Text)
    let mipSampled = DescriptorLayout(VulkanDescriptorLayoutId.BackdropMipSampled)
    let mipStorage = DescriptorLayout(VulkanDescriptorLayoutId.BackdropMipStorage)
    let frag = uint32(VkConstants.VK_SHADER_STAGE_FRAGMENT_BIT)
    let vert = uint32(VkConstants.VK_SHADER_STAGE_VERTEX_BIT)
    let comp = uint32(VkConstants.VK_SHADER_STAGE_COMPUTE_BIT)

    pipelineLayouts[int32(VulkanPipelineLayoutId.Primitive)] = VulkanPipelineFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VkDescriptorSetLayout]([]VkDescriptorSetLayout{sampled, clip, primitive, stroke}),
      vert, uint32(Unsafe.SizeOf[BatchedPrimitivePassConstants]()))
    pipelineLayouts[int32(VulkanPipelineLayoutId.Blend)] = VulkanPipelineFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VkDescriptorSetLayout]([]VkDescriptorSetLayout{sampled, sampled, recordBuffer, clip}))
    pipelineLayouts[int32(VulkanPipelineLayoutId.ShaderEffect)] = VulkanPipelineFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VkDescriptorSetLayout]([]VkDescriptorSetLayout{sampled, sampled, effectData, recordBuffer}),
      frag, ShaderEffectPushConstantBytes)
    pipelineLayouts[int32(VulkanPipelineLayoutId.BackdropBlur)] = VulkanPipelineFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VkDescriptorSetLayout]([]VkDescriptorSetLayout{sampled, clip, recordBuffer}),
      frag, uint32(Unsafe.SizeOf[BackdropBlurPushConstants]()))
    pipelineLayouts[int32(VulkanPipelineLayoutId.BackdropMip)] = VulkanPipelineFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VkDescriptorSetLayout]([]VkDescriptorSetLayout{mipSampled, mipStorage}),
      comp, uint32(Unsafe.SizeOf[BackdropMipPushConstants]()))
    pipelineLayouts[int32(VulkanPipelineLayoutId.Text)] = VulkanPipelineFactory.CreateLayout(
      device, dispatch, objectAccounting, ReadOnlySpan[VkDescriptorSetLayout]([]VkDescriptorSetLayout{text, clip, recordBuffer}),
      vert, uint32(Unsafe.SizeOf[HbGpuTextFrameConstants]()))
  }

  internal func Collect(completedSubmissionSerial uint64) {
    if disposed { return }
    for state in formatStates { state?.CollectRetiredPipelines(completedSubmissionSerial) }
  }

  internal func PipelinesFor(targetFormat VkFormat) VulkanSharedPrimitiveFormatState {
    EnsureOpen()
    let slot = if targetFormat == VkConstants.VK_FORMAT_R8G8B8A8_UNORM { 0 }
      else if targetFormat == VkConstants.VK_FORMAT_B8G8R8A8_UNORM { 1 }
      else { throw ArgumentException("Vulkan primitive pipeline requires a UNORM RGBA target", "targetFormat") }
    if let existing = formatStates[slot] { return existing }
    let created = VulkanSharedPrimitiveFormatState(this, targetFormat)
    formatStates[slot] = created
    return created
  }

  internal func PreparePipelinesAfterPresent(materializePrimitives bool) {
    EnsureOpen()
    if preparationThread != nil { return }
    materializePrimitivesOnPrepare = materializePrimitives
    let _ = PipelinesFor(VkConstants.VK_FORMAT_R8G8B8A8_UNORM)
    let _ = PipelinesFor(VkConstants.VK_FORMAT_B8G8R8A8_UNORM)
    let worker = Thread(() -> { PreparePipelines() })
    worker.IsBackground = true
    worker.Priority = ThreadPriority.BelowNormal
    preparationThread = worker
    worker.Start()
  }

  private func PreparePipelines() {
    try {
      if materializePrimitivesOnPrepare {
        for state in formatStates {
          if Volatile.Read(in preparationStopped) != 0 { return }
          state?.MaterializePipelines()
        }
      }
      if Volatile.Read(in preparationStopped) != 0 { return }
      let blur = ShaderEffect(ShaderEffectProgram.LoadEmbedded("filtered_backdrop.goo-effect"))
      for state in formatStates {
        if Volatile.Read(in preparationStopped) != 0 { return }
        let _ = state?.ResolveShaderEffectPipeline(blur, 0uL, true)
        if Volatile.Read(in preparationStopped) != 0 { return }
        let _ = state?.ResolveShaderEffectPipeline(BackdropBlurEffect.Shared, 0uL, true)
      }
      if Volatile.Read(in preparationStopped) != 0 { return }
      pipelineCache.Persist()
      if OperatingSystem.IsLinux() {
        let program = NativeLibrary.GetMainProgramHandle()
        if NativeLibrary.TryGetExport(program, "gnu_get_libc_version", out _)
          && NativeLibrary.TryGetExport(program, "malloc_trim", out var address) {
          let nullable = address as (unmanaged[Cdecl](nuint) -> int32)?
          if nullable != nil {
            let trim = nullable
            let _ = trim(nuint(0))
          }
        }
      }
    } catch (error Exception) { }
  }

  private func LoadShaderCode(fileName string) []uint8 {
    let code = VulkanShaderAssets.Read(fileName)
    if code.Length == 0 || (code.Length & 3) != 0 {
      throw InvalidDataException("Invalid SPIR-V artifact: " + fileName)
    }
    return code
  }

  private func CreateShaderModule(code []uint8, fileName string) VkShaderModule ->
    VulkanPipelineFactory.CreateShaderModule(device, dispatch, objectAccounting, code, fileName)

  internal func StopPipelinePreparation() {
    Volatile.Write(ref preparationStopped, 1)
    for state in formatStates { state?.StopPreparation() }
    preparationThread?.Join()
  }

  public func Dispose() {
    if disposed { return }
    StopPipelinePreparation()
    disposed = true
    for index in 0 ... formatStates.Length {
      if let state = formatStates[index] {
        state.Dispose()
        formatStates[index] = nil
      }
    }
    VulkanNativeHandleDestroyer.DestroyPipeline(
      device, dispatch.vkDestroyPipeline, objectAccounting, ref backdropMipPipeline)
    for index in 0 ... pipelineLayouts.Length {
      VulkanNativeHandleDestroyer.DestroyPipelineLayout(
        device, dispatch.vkDestroyPipelineLayout, objectAccounting, ref pipelineLayouts[index])
    }
    for index in 0 ... descriptorLayouts.Length {
      VulkanNativeHandleDestroyer.DestroyDescriptorSetLayout(
        device, dispatch.vkDestroyDescriptorSetLayout, objectAccounting, ref descriptorLayouts[index])
    }
    for index in 0 ... modules.Length {
      VulkanNativeHandleDestroyer.DestroyShaderModule(
        device, dispatch.vkDestroyShaderModule, objectAccounting, ref modules[index])
    }
  }

  private func EnsureOpen() {
    if disposed { throw ObjectDisposedException("VulkanSharedPrimitiveState") }
  }

  deinit {
    Dispose()
  }
}
