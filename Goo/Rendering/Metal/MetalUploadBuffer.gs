package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

/// CPU-writable Metal buffer: Shared+WriteCombined on Apple Silicon UMA, Managed+didModifyRange on Intel Macs.
internal unsafe sealed class MetalUploadBuffer : IDisposable {
  private let device nint
  private let unifiedMemory bool
  private var buffer nint
  private var mappedAddress nint
  private var capacity uint64
  private var usedBytes uint64
  private var disposed bool

  internal init(device nint, unifiedMemory bool, initialCapacity uint64) {
    this.device = device
    this.unifiedMemory = unifiedMemory
    EnsureCapacity(Math.Max(initialCapacity, 4096uL))
  }

  internal prop Handle nint { get -> buffer }
  internal prop MappedAddress nint { get -> mappedAddress }
  internal prop Capacity uint64 { get -> capacity }
  internal prop UsedBytes uint64 { get -> usedBytes }

  internal func Reset() { usedBytes = 0uL }

  internal func EnsureCapacity(requiredBytes uint64) {
    ObjectDisposedException.ThrowIf(disposed, "MetalUploadBuffer")
    if requiredBytes <= capacity && buffer != nint(0) { return }
    var next = Math.Max(capacity * 2uL, 4096uL)
    while next < requiredBytes { next *= 2uL }
    if buffer != nint(0) {
      MetalAbi.Release(buffer)
      buffer = nint(0)
      mappedAddress = nint(0)
    }
    let options = unifiedMemory
      ? (uint64(MtlResourceOptions.StorageModeShared) | uint64(MtlResourceOptions.CpuCacheModeWriteCombined))
      : uint64(MtlResourceOptions.StorageModeManaged)
    let created = MetalAbi.SendPtrUInt64UInt64(device, MetalSelectors.NewBufferWithLengthOptions, next, options)
    if created == nint(0) {
      throw InvalidOperationException("MTLDevice.newBufferWithLength:options: returned null")
    }
    buffer = created
    mappedAddress = MetalAbi.SendPtr(created, MetalSelectors.Contents)
    capacity = next
  }

  internal func UploadBytes(source nint, byteCount uint64) {
    let size = Math.Max(byteCount, 16uL)
    EnsureCapacity(size)
    if byteCount > 0uL && source != nint(0) {
      let _ = MetalAbi.CopyBytes(mappedAddress, source, nuint(byteCount))
    } else {
      Span[uint8](*uint8(mappedAddress), 16).Clear()
    }
    usedBytes = size
    FlushIfManaged()
  }

  internal func FlushIfManaged() {
    if unifiedMemory || usedBytes == 0uL || buffer == nint(0) { return }
    MetalAbi.SendVoidRange(buffer, MetalSelectors.DidModifyRange, NsRange{ Location: 0uL, Length: usedBytes })
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if buffer != nint(0) {
      MetalAbi.Release(buffer)
      buffer = nint(0)
    }
    mappedAddress = nint(0)
    capacity = 0uL
    usedBytes = 0uL
  }
}

internal sealed class MetalFrameSlot : IDisposable {
  internal let Primitives MetalUploadBuffer
  internal let Transforms MetalUploadBuffer
  internal let Orders MetalUploadBuffer
  internal let PassConsts MetalUploadBuffer
  internal let Scissors MetalUploadBuffer
  internal let Paths MetalUploadBuffer
  internal let Strokes MetalUploadBuffer
  internal let TextInstances MetalUploadBuffer
  internal let TextParams MetalUploadBuffer
  internal let EffectData MetalUploadBuffer
  internal let EffectParams MetalUploadBuffer
  internal var PendingSignalValue uint64

  internal init(device nint, unifiedMemory bool) {
    Primitives = MetalUploadBuffer(device, unifiedMemory, 65536uL)
    Transforms = MetalUploadBuffer(device, unifiedMemory, 8192uL)
    Orders = MetalUploadBuffer(device, unifiedMemory, 16384uL)
    PassConsts = MetalUploadBuffer(device, unifiedMemory, 4096uL)
    Scissors = MetalUploadBuffer(device, unifiedMemory, 32768uL)
    Paths = MetalUploadBuffer(device, unifiedMemory, 32768uL)
    Strokes = MetalUploadBuffer(device, unifiedMemory, 16384uL)
    TextInstances = MetalUploadBuffer(device, unifiedMemory, 32768uL)
    TextParams = MetalUploadBuffer(device, unifiedMemory, 4096uL)
    EffectData = MetalUploadBuffer(device, unifiedMemory, 4096uL)
    EffectParams = MetalUploadBuffer(device, unifiedMemory, 4096uL)
  }

  public func Dispose() {
    Primitives.Dispose()
    Transforms.Dispose()
    Orders.Dispose()
    PassConsts.Dispose()
    Scissors.Dispose()
    Paths.Dispose()
    Strokes.Dispose()
    TextInstances.Dispose()
    TextParams.Dispose()
    EffectData.Dispose()
    EffectParams.Dispose()
  }
}

internal sealed class MetalLayerTexture : IDisposable {
  internal var Width int32
  internal var Height int32
  internal var Format MtlPixelFormat
  internal var Handle nint
  internal var InUse bool

  public func Dispose() {
    if Handle != nint(0) {
      MetalAbi.Release(Handle)
      Handle = nint(0)
    }
  }
}

internal sealed class MetalMipPyramid : IDisposable {
  internal var Width int32
  internal var Height int32
  internal var MipLevels int32
  internal var Format MtlPixelFormat
  internal var Handle nint
  internal var LevelViews []nint = Array.Empty[nint]()

  public func Dispose() {
    for i in 0 ... LevelViews.Length {
      if LevelViews[i] != nint(0) { MetalAbi.Release(LevelViews[i]) }
    }
    LevelViews = Array.Empty[nint]()
    if Handle != nint(0) {
      MetalAbi.Release(Handle)
      Handle = nint(0)
    }
  }
}

internal sealed class MetalTextAtlasTexture : IDisposable {
  internal var Version uint64
  internal var Width int32
  internal var Height int32
  internal var UploadedBytes int32
  internal var LastFrame uint64
  internal var Handle nint

  public func Dispose() {
    if Handle != nint(0) {
      MetalAbi.Release(Handle)
      Handle = nint(0)
    }
  }
}

internal sealed class MetalUploadedImage : IDisposable {
  internal var LogicalId uint64
  internal var Version uint64
  internal var GlyphCount int32
  internal var Width int32
  internal var Height int32
  internal var LastFrame uint64
  internal var Handle nint
  internal var StagingPixels []uint8 = Array.Empty[uint8]()

  public func Dispose() {
    if Handle != nint(0) {
      MetalAbi.Release(Handle)
      Handle = nint(0)
    }
  }
}

internal unsafe sealed class MetalTexturePool : IDisposable {
  private let ctx MetalDeviceContext
  private let layers List[MetalLayerTexture] = List[MetalLayerTexture]()
  private let atlases Dictionary[int32, MetalTextAtlasTexture] = Dictionary[int32, MetalTextAtlasTexture]()
  private let images Dictionary[uint64, MetalUploadedImage] = Dictionary[uint64, MetalUploadedImage]()
  private let staleKeys List[uint64] = List[uint64]()
  private let staleAtlases List[int32] = List[int32]()
  private var pyramid MetalMipPyramid?

  internal init(context MetalDeviceContext) { ctx = context }

  internal func ResetFrameLayers() {
    for i in 0 ... layers.Count { layers[i].InUse = false }
  }

  internal func GetLayer(slot int32) MetalLayerTexture -> layers[slot]

  internal func AcquireLayer(width int32, height int32, format MtlPixelFormat, exactExtent bool) int32 {
    let allocW = exactExtent ? Math.Max(1, width) : Math.Max(64, (width + 63) & ~63)
    let allocH = exactExtent ? Math.Max(1, height) : Math.Max(64, (height + 63) & ~63)
    var best = -1
    var bestArea = Int64.MaxValue
    for i in 0 ... layers.Count {
      let item = layers[i]
      if item.InUse || item.Format != format { continue }
      let fits = exactExtent
        ? (item.Width == allocW && item.Height == allocH)
        : (item.Width >= width && item.Height >= height)
      if fits {
        let area = int64(item.Width) * int64(item.Height)
        if area < bestArea {
          bestArea = area
          best = i
        }
      }
    }
    if best >= 0 {
      layers[best].InUse = true
      return best
    }
    let created = CreateTexture2D(allocW, allocH, format, 1,
      MtlTextureUsage.ShaderRead | MtlTextureUsage.RenderTarget, MtlStorageMode.Private)
    let entry = MetalLayerTexture{ Width: allocW, Height: allocH, Format: format, Handle: created, InUse: true }
    let idx = layers.Count
    layers.Add(entry)
    return idx
  }

  internal func ReleaseLayer(slot int32) {
    if slot >= 0 && slot < layers.Count { layers[slot].InUse = false }
  }

  internal func EnsureMipPyramid(width int32, height int32, levels int32, format MtlPixelFormat) MetalMipPyramid {
    let w = Math.Max(1, width)
    let h = Math.Max(1, height)
    let mips = Math.Clamp(levels, 1, 8)
    if let cur = pyramid && cur.Width >= w && cur.Height >= h && cur.MipLevels >= mips && cur.Format == format {
      return cur
    }
    pyramid?.Dispose()
    let tex = CreateTexture2D(w, h, format, mips,
      MtlTextureUsage.ShaderRead | MtlTextureUsage.ShaderWrite | MtlTextureUsage.RenderTarget,
      MtlStorageMode.Private)
    let views = [mips]nint
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      for level in 0 ... mips {
        views[level] = MetalAbi.SendNewTextureView(tex, MetalSelectors.NewTextureView,
          uint64(int32(format)), uint64(MtlTextureType.Type2D),
          NsRange{ Location: uint64(level), Length: 1uL }, NsRange{ Location: 0uL, Length: 1uL })
      }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
    let created = MetalMipPyramid{ Width: w, Height: h, MipLevels: mips, Format: format, Handle: tex, LevelViews: views }
    pyramid = created
    return created
  }

  internal func UploadTextAtlases(atlasesSet VulkanTextAtlasSet, text VulkanTextScene, frameSerial uint64) {
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      for slot in 0 ... atlasesSet.AtlasSlotCapacity {
        if !atlasesSet.IsActive(slot) { continue }
        let bytes = text.AtlasBytes(slot, out var length)
        if length == 0 { continue }
        let version = atlasesSet.IdentityAt(slot).Version
        let reqTexels = Math.Max(131072, (bytes.Length + 7) / 8)
        let texHeight = Math.Max(128, (reqTexels + 1023) / 1024)
        if !atlases.TryGetValue(slot, out var entry) || entry.Version != version || entry.Height < texHeight {
          entry?.Dispose()
          let storage = ctx.Capabilities.HasUnifiedMemory ? MtlStorageMode.Shared : MtlStorageMode.Managed
          let tex = CreateTexture2D(1024, texHeight, MtlPixelFormat.RGBA16Sint, 1,
            MtlTextureUsage.ShaderRead, storage)
          entry = MetalTextAtlasTexture{ Version: version, Width: 1024, Height: texHeight, Handle: tex }
          atlases[slot] = entry
        }
        var offset = entry.UploadedBytes
        if offset < length {
          fixed srcPtr *uint8 = bytes {
            while offset < length {
              let col = (offset / 8) % 1024
              let row = offset / 8192
              let count = Math.Min(1024 - col, (length - offset) / 8)
              if count <= 0 { break }
              let region = MtlRegion{
                Origin: MtlOrigin{ X: uint64(col), Y: uint64(row), Z: 0uL },
                Size: MtlSize{ Width: uint64(count), Height: 1uL, Depth: 1uL },
              }
              MetalAbi.SendReplaceRegion(entry.Handle,
                MetalSelectors.ReplaceRegionMipmapLevelWithBytesBytesPerRow,
                region, 0uL, nint(srcPtr + offset), uint64(count) * 8uL)
              offset += count * 8
            }
          }
          entry.UploadedBytes = length
        }
        entry.LastFrame = frameSerial
      }
      staleAtlases.Clear()
      for kv in atlases {
        if kv.Value.LastFrame != frameSerial { staleAtlases.Add(kv.Key) }
      }
      for key in staleAtlases {
        atlases[key].Dispose()
        atlases.Remove(key)
      }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
  }

  internal func GetTextAtlasHandle(slot int32) nint ->
    atlases.TryGetValue(slot, out var entry) ? entry.Handle : nint(0)

  internal func ResolveImageTexture(id ResourceId, source SoftwareImage, text VulkanTextScene, frameSerial uint64) nint {
    let glyphCount = text.BitmapGlyphCount(id)
    if !images.TryGetValue(id.LogicalId, out var entry) {
      entry = MetalUploadedImage{ LogicalId: id.LogicalId }
      images[id.LogicalId] = entry
    }
    entry.LastFrame = frameSerial
    if entry.Version != id.Version || entry.GlyphCount != glyphCount || entry.Handle == nint(0) {
      let level = source.Levels[0]
      let pixelCount = level.Width * level.Height
      let byteCount = pixelCount * 4
      if entry.StagingPixels.Length != byteCount { entry.StagingPixels = [byteCount]uint8 }
      let src = level.Pixels
      let dst = entry.StagingPixels
      for i in 0 ... pixelCount {
        let px = src[i]
        let off = i * 4
        dst[off] = uint8((px >> 16) & 255u)
        dst[off + 1] = uint8((px >> 8) & 255u)
        dst[off + 2] = uint8(px & 255u)
        dst[off + 3] = uint8(px >> 24)
      }
      if entry.Handle == nint(0) || entry.Width != level.Width || entry.Height != level.Height {
        if entry.Handle != nint(0) { MetalAbi.Release(entry.Handle) }
        let storage = ctx.Capabilities.HasUnifiedMemory ? MtlStorageMode.Shared : MtlStorageMode.Managed
        entry.Handle = CreateTexture2D(level.Width, level.Height, MtlPixelFormat.RGBA8Unorm, 1,
          MtlTextureUsage.ShaderRead, storage)
        entry.Width = level.Width
        entry.Height = level.Height
      }
      let region = MtlRegion{
        Origin: MtlOrigin{ X: 0uL, Y: 0uL, Z: 0uL },
        Size: MtlSize{ Width: uint64(level.Width), Height: uint64(level.Height), Depth: 1uL },
      }
      fixed ptr *uint8 = dst {
        MetalAbi.SendReplaceRegion(entry.Handle,
          MetalSelectors.ReplaceRegionMipmapLevelWithBytesBytesPerRow,
          region, 0uL, nint(ptr), uint64(level.Width) * 4uL)
      }
      entry.Version = id.Version
      entry.GlyphCount = glyphCount
    }
    return entry.Handle
  }

  internal func SweepStaleImages(frameSerial uint64) {
    staleKeys.Clear()
    for kv in images {
      if kv.Value.LastFrame != frameSerial { staleKeys.Add(kv.Key) }
    }
    for key in staleKeys {
      images[key].Dispose()
      images.Remove(key)
    }
  }

  internal func CreateTexture2D(
    width int32, height int32, format MtlPixelFormat, mipLevels int32,
    usage MtlTextureUsage, storage MtlStorageMode
  ) nint {
    let pool = MetalAbi.PushAutoreleasePool()
    try {
      let cls = MetalAbi.GetClass("MTLTextureDescriptor")
      let desc = MetalAbi.SendPtr(MetalAbi.SendPtr(cls, MetalSelectors.Alloc), MetalSelectors.Init)
      try {
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetTextureType, uint64(MtlTextureType.Type2D))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetPixelFormat, uint64(int32(format)))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetWidth, uint64(Math.Max(1, width)))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetHeight, uint64(Math.Max(1, height)))
        if mipLevels > 1 {
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetMipmapLevelCount, uint64(mipLevels))
        }
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetUsage, uint64(int32(usage)))
        MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetStorageMode, uint64(int32(storage)))
        let tex = MetalAbi.SendPtrPtr(ctx.Device, MetalSelectors.NewTextureWithDescriptor, desc)
        if tex == nint(0) { throw InvalidOperationException("MTLDevice.newTextureWithDescriptor returned null") }
        return tex
      } finally { MetalAbi.Release(desc) }
    } finally { MetalAbi.PopAutoreleasePool(pool) }
  }

  public func Dispose() {
    pyramid?.Dispose()
    pyramid = nil
    for item in layers { item.Dispose() }
    layers.Clear()
    for item in atlases.Values { item.Dispose() }
    atlases.Clear()
    for item in images.Values { item.Dispose() }
    images.Clear()
  }
}
