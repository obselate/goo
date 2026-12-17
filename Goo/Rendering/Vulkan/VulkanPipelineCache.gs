package Goo

import System
import System.Buffers.Binary
import System.Diagnostics
import System.IO
import System.Security.Cryptography
import System.Threading

private func readU32(s ReadOnlySpan[uint8], off int32) uint32 ->
  BinaryPrimitives.ReadUInt32LittleEndian(s.Slice(off, 4))

private func isCacheFile(name string) bool {
  if name.Length != 79 || !name.StartsWith("v1-", StringComparison.Ordinal)
    || !name.EndsWith(".bin", StringComparison.Ordinal) { return false }
  for i in 3 ... 75 {
    let c = name[i]
    if (i == 11 || i == 20 || i == 29 || i == 62) ? c != '-' : !Char.IsAsciiHexDigit(c) {
      return false
    }
  }
  return true
}

internal unsafe sealed class VulkanPipelineCache : IDisposable {
  private const MaxBytes int32 = 64 * 1024 * 1024
  private const HeaderBytes int32 = 32
  private const UuidBytes int32 = 16

  private let dev VkDevice
  private let vk VkDeviceDispatch
  private let acc VulkanObjectAccounting?
  private let gate ReaderWriterLockSlim = ReaderWriterLockSlim()
  private let persistGate object = Object()
  private var path string = ""
  private var cache VkPipelineCache
  private var persistOn bool
  private var loadedBytes int64
  private var lastDigest ([]uint8)?
  private var disposed bool
  private var traceId string?
  private var traceBase int64 = -1L

  private func TraceCache(
    rec FrameRecorder, ev uint32, src string, bytes uint64 = 0uL,
    baseline bool = false, remove bool = false) uint64 {
    let id = rec.NativeResource(FrameResourceKind.PipelineCache, uint64(dev), cache.Raw, remove: remove)
    rec.Resource(FrameResourceKind.PipelineCache, id, ev, src, bytes: bytes, device: uint64(dev), baseline: baseline)
    return id
  }

  internal func ProfileResources(rec FrameRecorder) {
    if traceId == rec.TraceId && traceBase == rec.BaselineVersion { return }
    traceId = rec.TraceId
    traceBase = rec.BaselineVersion
    let _ = TraceCache(rec, VulkanDiagnosticEventIds.ResourceCreate, "pipeline.cache", uint64(loadedBytes), baseline: true)
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    vendorId uint32, deviceId uint32, driverVersion uint32,
    pipelineCacheUuid *uint8, nativeObjectAccounting VulkanObjectAccounting?) {
    dev = nativeDevice
    vk = nativeDispatch
    acc = nativeObjectAccounting
    if dev == VkDevice.Null || pipelineCacheUuid == nil { return }
    try {
      let uuid = ReadOnlySpan[uint8](pipelineCacheUuid, UuidBytes).ToArray()
      let local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
      if local == "" { return }
      let dig = Convert.ToHexString(VulkanShaderAssets.Read("shaders.sha256")).Substring(0, 16)
      let id = "${vendorId.ToString("X8")}-${deviceId.ToString("X8")}-${driverVersion.ToString("X8")}"
      path = Path.Combine(local, "Goo", "Vulkan", "PipelineCache",
        "v1-$id-${Convert.ToHexString(uuid)}-$dig.bin")
      persistOn = true
      let rec = FrameRecorder.Current
      let t0 = rec != nil ? Stopwatch.GetTimestamp() : 0L
      let data = LoadInitial(vendorId, deviceId, uuid)
      let t1 = rec != nil ? Stopwatch.GetTimestamp() : 0L
      cache = Create(data)
      let hit = cache != VkPipelineCache.Null && data.Length != 0
      if cache == VkPipelineCache.Null && data.Length != 0 { cache = Create(Array.Empty[uint8]()) }
      if cache == VkPipelineCache.Null {
        persistOn = false
        path = ""
        return
      }
      acc?.Allocate()
      if hit {
        loadedBytes = int64(data.Length)
        lastDigest = SHA256.HashData(data)
      }
      if let tr = rec {
        let rid = TraceCache(tr, VulkanDiagnosticEventIds.ResourceCreate, "pipeline.cache.create", uint64(loadedBytes))
        let op = loadedBytes > 0L ? "pipeline.cache.load.hit" : "pipeline.cache.load.miss"
        tr.ResourceDuration(FrameResourceKind.PipelineCache, rid, op, t0,
          bytes: uint64(data.Length), device: uint64(dev), end: t1)
      }
    } catch (_ Exception) {
      if cache != VkPipelineCache.Null { vkIgnore(() -> { vk.vkDestroyPipelineCache(dev, cache, nil) }) }
      persistOn = false
      path = ""
      cache = VkPipelineCache.Null
      loadedBytes = 0L
      lastDigest = nil
    }
  }

  internal func CreateGraphicsPipelines(
    count uint32, infos *VkGraphicsPipelineCreateInfo, pipes *VkPipeline) VkResult {
    gate.EnterReadLock()
    try {
      let rec = FrameRecorder.Current
      let t0 = rec != nil ? Stopwatch.GetTimestamp() : 0L
      let r = vk.vkCreateGraphicsPipelines(dev, cache, count, infos, nil, pipes)
      if let tr = rec {
        let t1 = Stopwatch.GetTimestamp()
        let parent = tr.NativeResource(FrameResourceKind.PipelineCache, uint64(dev), cache.Raw)
        for i in 0 ... int32(count) {
          let id = tr.NativeResource(FrameResourceKind.Pipeline, uint64(dev), pipes[i].Raw)
          tr.ResourceDuration(FrameResourceKind.Pipeline, id, "pipeline.create", t0,
            device: uint64(dev), result: int32(r), end: t1)
          if r == VkConstants.VK_SUCCESS && pipes[i] != VkPipeline.Null {
            tr.Resource(FrameResourceKind.Pipeline, id, VulkanDiagnosticEventIds.ResourceCreate, "pipeline",
              device: uint64(dev), parent: parent)
          }
        }
      }
      return r
    } finally { gate.ExitReadLock() }
  }

  internal func CreateComputePipeline(info *VkComputePipelineCreateInfo, pipe *VkPipeline) VkResult {
    gate.EnterReadLock()
    try { return vk.vkCreateComputePipelines(dev, cache, 1u, info, nil, pipe) }
    finally { gate.ExitReadLock() }
  }

  private func Create(data []uint8) VkPipelineCache {
    fixed pin *uint8 = data {
      var h = VkPipelineCache.Null
      var info = VkPipelineCacheCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO,
        initialDataSize: nuint(data.Length), pInitialData: data.Length != 0 ? *void(pin) : nil,
      }
      if vk.vkCreatePipelineCache(dev, &info, nil, &h) == VkConstants.VK_SUCCESS { return h }
      if h != VkPipelineCache.Null { vkIgnore(() -> { vk.vkDestroyPipelineCache(dev, h, nil) }) }
      return VkPipelineCache.Null
    }
  }

  private func LoadInitial(vId uint32, dId uint32, uuid []uint8) []uint8 {
    try {
      if !File.Exists(path) { return Array.Empty[uint8]() }
      let data = BoundedInput.ReadFile(path, MaxBytes, "Vulkan pipeline cache")
      let s = ReadOnlySpan[uint8](data)
      if data.Length < HeaderBytes || readU32(s, 0) != uint32(HeaderBytes)
        || readU32(s, 4) != 1u || readU32(s, 8) != vId || readU32(s, 12) != dId
        || !MemoryExtensions.SequenceEqual[uint8](s.Slice(16, UuidBytes), uuid.AsSpan()) {
        return Array.Empty[uint8]()
      }
      return data
    } catch (_ Exception) { return Array.Empty[uint8]() }
  }

  internal func Persist() {
    var snap (([]uint8)?, int32) = (nil, 0)
    gate.EnterReadLock()
    try { if !disposed { snap = Snapshot() } }
    finally { gate.ExitReadLock() }
    if let bytes = snap.Item1 { WriteDisk(bytes, snap.Item2) }
  }

  private func Snapshot() (([]uint8)?, int32) {
    if !persistOn || cache == VkPipelineCache.Null || path == "" { return (nil, 0) }
    try {
      var sz nuint = 0u
      if vk.vkGetPipelineCacheData(dev, cache, &sz, nil) != VkConstants.VK_SUCCESS
        || sz < nuint(HeaderBytes) || sz > nuint(MaxBytes) { return (nil, 0) }
      let data = [int32(sz)]uint8
      fixed pin *uint8 = data {
        var got = sz
        let r = vk.vkGetPipelineCacheData(dev, cache, &got, *void(pin))
        return r == VkConstants.VK_SUCCESS && got >= nuint(HeaderBytes)
          && got <= nuint(data.Length) ? (data, int32(got)) : (nil, 0)
      }
    } catch (_ Exception) { return (nil, 0) }
  }

  private func WriteDisk(data []uint8, len int32) {
    lock persistGate {
      let dir = Path.GetDirectoryName(path) ?? ""
      try {
        let slice = ReadOnlySpan[uint8](data, 0, len)
        let dig = SHA256.HashData(slice)
        if let prev = lastDigest
          && MemoryExtensions.SequenceEqual[uint8](prev.AsSpan(), dig.AsSpan()) { return }
        if dir != "" {
          Directory.CreateDirectory(dir)
          let tmp = "$path.${Environment.ProcessId}.${Guid.NewGuid().ToString("N")}.tmp"
          try {
            File.WriteAllBytes(tmp, slice)
            File.Move(tmp, path, true)
          } finally { vkIgnore(() -> { if File.Exists(tmp) { File.Delete(tmp) } }) }
        }
        lastDigest = dig
      } catch (_ Exception) { } finally {
        if dir != "" { PruneOld(dir) }
      }
    }
  }

  private func PruneOld(dir string) {
    vkIgnore(() -> {
      let cutoff = DateTime.UtcNow.AddDays(-30.0)
      let cur = Path.GetFileName(path)
      for p in Directory.EnumerateFiles(dir, "v1-*.bin", SearchOption.TopDirectoryOnly) {
        vkIgnore(() -> {
          let name = Path.GetFileName(p)
          if isCacheFile(name) && !String.Equals(name, cur, StringComparison.OrdinalIgnoreCase)
            && File.GetLastWriteTimeUtc(p) < cutoff { File.Delete(p) }
        })
      }
    })
  }

  private func DisposeCore(save bool) {
    var snap (([]uint8)?, int32) = (nil, 0)
    gate.EnterWriteLock()
    try {
      if disposed { return }
      disposed = true
      if save { snap = Snapshot() }
      if cache != VkPipelineCache.Null {
        vk.vkDestroyPipelineCache(dev, cache, nil)
        if let rec = FrameRecorder.Current {
          let _ = TraceCache(rec, VulkanDiagnosticEventIds.PipelineDestroy, "pipeline.cache.destroy", remove: true)
        }
        acc?.Release()
        cache = VkPipelineCache.Null
      }
    } finally { gate.ExitWriteLock() }
    if let bytes = snap.Item1 { WriteDisk(bytes, snap.Item2) }
  }

  internal func DisposeAfterDeviceLoss() -> DisposeCore(false)
  public func Dispose() -> DisposeCore(true)
}
