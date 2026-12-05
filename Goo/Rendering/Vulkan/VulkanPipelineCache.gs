package Goo

import System
import System.Buffers.Binary
import System.Diagnostics
import System.IO
import System.Security.Cryptography
import System.Threading

internal data struct VulkanPipelineCacheMetrics {
  var Enabled bool
  var LoadedBytes int64
  var PersistedBytes int64
  var GraphicsPipelineCreateCount int64
  var GraphicsPipelineCreateNanoseconds int64
}

internal unsafe sealed class VulkanPipelineCache : IDisposable {
  private const MaximumCacheBytes int32 = 64 * 1024 * 1024
  private const HeaderBytes int32 = 32
  private const PipelineCacheUuidBytes int32 = 16
  private const PipelineCacheHeaderVersionOne uint32 = 1u
  private const HeaderSizeOffset int32 = 0
  private const HeaderVersionOffset int32 = 4
  private const HeaderVendorOffset int32 = 8
  private const HeaderDeviceOffset int32 = 12
  private const HeaderUuidOffset int32 = 16
  private const ManifestDigestHexChars int32 = 16
  private const CacheSchema string = "v1"
  private const CacheExtension string = ".bin"
  private const CacheRetentionDays int32 = 30
  private const NanosecondsPerSecond float64 = 1_000_000_000.0

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let objectAccounting VulkanObjectAccounting?
  private let cacheGate ReaderWriterLockSlim = ReaderWriterLockSlim()
  private let persistGate object = Object()
  private let metricsGate object = Object()
  private var cachePath string = ""
  private var cache VkPipelineCache
  private var persistenceEnabled bool
  private var loadedBytes int64
  private var persistedBytes int64
  private var lastPersistedDigest ([]uint8)?
  private var graphicsPipelineCreateCount int64
  private var graphicsPipelineCreateNanoseconds int64
  private var disposed bool
  private var profileTraceId string?
  private var profileBaseline int64 = -1L

  internal func ProfileResources(recorder FrameRecorder) {
    if profileTraceId == recorder.TraceId && profileBaseline == recorder.BaselineVersion { return }
    profileTraceId = recorder.TraceId
    profileBaseline = recorder.BaselineVersion
    recorder.Resource(FrameResourceKind.PipelineCache,
      recorder.NativeResource(FrameResourceKind.PipelineCache, uint64(device), cache.Raw),
      VulkanDiagnosticEventIds.ResourceCreate, "pipeline.cache",
      bytes: uint64(loadedBytes), device: uint64(device), baseline: true)
  }

  internal init(nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    vendorId uint32, deviceId uint32, driverVersion uint32,
    pipelineCacheUuid *uint8, nativeObjectAccounting VulkanObjectAccounting?) {
      device = nativeDevice
      dispatch = nativeDispatch
      objectAccounting = nativeObjectAccounting
      if nativeDevice == VkDevice.Null || pipelineCacheUuid == nil
        || Environment.GetEnvironmentVariable("GOO_VK_PIPELINE_CACHE") == "0" {
          return
        }
      try {
        let uuid = ReadOnlySpan[uint8](pipelineCacheUuid, PipelineCacheUuidBytes).ToArray()
        cachePath = ResolveCachePath(vendorId, deviceId, driverVersion, uuid)
        if cachePath == "" { return }
        persistenceEnabled = true
        let recorder = FrameRecorder.Current
        let loadStart = if recorder != nil { Stopwatch.GetTimestamp() } else { 0L }
        let initialData = LoadInitialData(vendorId, deviceId, uuid)
        let loadEnd = if recorder != nil { Stopwatch.GetTimestamp() } else { 0L }
        cache = Create(initialData)
        var initialDataAccepted = cache != VkPipelineCache.Null
        if cache == VkPipelineCache.Null && initialData.Length != 0 {
          cache = Create(Array.Empty[uint8]())
          initialDataAccepted = false
        }
        if cache == VkPipelineCache.Null {
          persistenceEnabled = false
          cachePath = ""
          return
        }
        if let accounting = objectAccounting {
          try {
            accounting.Allocate()
          } catch (error Exception) {
            let destroy = dispatch.vkDestroyPipelineCache
            destroy(device, cache, nil)
            cache = VkPipelineCache.Null
            rethrow
          }
        }
        if initialDataAccepted && initialData.Length != 0 {
          loadedBytes = int64(initialData.Length)
          lastPersistedDigest = SHA256.HashData(initialData)
        }
        if let trace = recorder {
          let id = trace.NativeResource(FrameResourceKind.PipelineCache, uint64(device), cache.Raw)
          trace.Resource(FrameResourceKind.PipelineCache, id, VulkanDiagnosticEventIds.ResourceCreate,
            "pipeline.cache.create", bytes: uint64(loadedBytes), device: uint64(device))
          trace.ResourceDuration(FrameResourceKind.PipelineCache, id,
            if loadedBytes > 0L { "pipeline.cache.load.hit" } else { "pipeline.cache.load.miss" },
            loadStart, bytes: uint64(initialData.Length), device: uint64(device), end: loadEnd)
        }
      } catch (error Exception) {
        if cache != VkPipelineCache.Null {
          let destroy = dispatch.vkDestroyPipelineCache
          try { destroy(device, cache, nil) } catch (cleanup Exception) { }
        }
        persistenceEnabled = false
        cachePath = ""
        cache = VkPipelineCache.Null
        loadedBytes = 0L
        lastPersistedDigest = nil
      }
    }

  internal prop Metrics VulkanPipelineCacheMetrics {
    get {
      cacheGate.EnterReadLock()
      try {
        lock (metricsGate) {
          return VulkanPipelineCacheMetrics{
            Enabled: cache != VkPipelineCache.Null,
            LoadedBytes: loadedBytes,
            PersistedBytes: persistedBytes,
            GraphicsPipelineCreateCount: graphicsPipelineCreateCount,
            GraphicsPipelineCreateNanoseconds: graphicsPipelineCreateNanoseconds,
          }
        }
      } finally {
        cacheGate.ExitReadLock()
      }
    }
  }

  internal func CreateGraphicsPipelines(count uint32,
    createInfos *VkGraphicsPipelineCreateInfo, pipelines *VkPipeline) VkResult {
      cacheGate.EnterReadLock()
      try {
        let start = Stopwatch.GetTimestamp()
        let create = dispatch.vkCreateGraphicsPipelines
        let result = create(device, cache, count, createInfos, nil, pipelines)
        let elapsed = Stopwatch.GetTimestamp() - start
        lock (metricsGate) {
          graphicsPipelineCreateCount += int64(count)
          graphicsPipelineCreateNanoseconds += TicksToNanoseconds(elapsed)
        }
        if let recorder = FrameRecorder.Current {
          let parent = recorder.NativeResource(FrameResourceKind.PipelineCache, uint64(device), cache.Raw)
          for i in 0 ... int32(count) {
            let id = recorder.NativeResource(FrameResourceKind.Pipeline, uint64(device), pipelines[i].Raw)
            recorder.ResourceDuration(FrameResourceKind.Pipeline, id, "pipeline.create", start,
              device: uint64(device), result: int32(result), end: start + elapsed)
            if result == VkConstants.VK_SUCCESS && pipelines[i] != VkPipeline.Null {
              recorder.Resource(FrameResourceKind.Pipeline, id, VulkanDiagnosticEventIds.ResourceCreate,
                "pipeline", device: uint64(device), parent: parent)
            }
          }
        }
        return result
      } finally {
        cacheGate.ExitReadLock()
      }
    }

  internal func CreateComputePipeline(info *VkComputePipelineCreateInfo, pipeline *VkPipeline) VkResult {
    cacheGate.EnterReadLock()
    try {
      let create = dispatch.vkCreateComputePipelines
      return create(device, cache, 1u, info, nil, pipeline)
    } finally {
      cacheGate.ExitReadLock()
    }
  }

  private func Create(initialData []uint8) VkPipelineCache {
    fixed pinned *uint8 = initialData {
      var created VkPipelineCache = VkPipelineCache.Null
      var info = VkPipelineCacheCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_PIPELINE_CACHE_CREATE_INFO,
        initialDataSize: nuint(initialData.Length),
        pInitialData: initialData.Length != 0 ? *void(pinned) : nil,
      }
      let create = dispatch.vkCreatePipelineCache
      let result = create(device, &info, nil, &created)
      if result != VkConstants.VK_SUCCESS {
        if created != VkPipelineCache.Null {
          let destroy = dispatch.vkDestroyPipelineCache
          try { destroy(device, created, nil) } catch (cleanup Exception) { }
        }
        return VkPipelineCache.Null
      }
      return created
    }
  }

  private func ResolveCachePath(vendorId uint32, deviceId uint32, driverVersion uint32, uuid []uint8) string {
    let manifestHash = VulkanShaderAssets.Read("shaders.sha256")
    let directoryOverride = Environment.GetEnvironmentVariable("GOO_VK_PIPELINE_CACHE_DIR")
    let root = if directoryOverride != nil && directoryOverride != "" {
      directoryOverride
    } else {
      let local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
      if local == "" { "" } else { Path.Combine(local, "Goo", "Vulkan", "PipelineCache") }
    }
    if root == "" { return "" }
    let fileName = CacheSchema
      + "-" + vendorId.ToString("X8")
      + "-" + deviceId.ToString("X8")
      + "-" + driverVersion.ToString("X8")
      + "-" + Convert.ToHexString(uuid)
      + "-" + Convert.ToHexString(manifestHash).Substring(0, ManifestDigestHexChars)
      + CacheExtension
    return Path.Combine(root, fileName)
  }

  private func LoadInitialData(vendorId uint32, deviceId uint32, uuid []uint8) []uint8 {
    try {
      if !File.Exists(cachePath) { return Array.Empty[uint8]() }
      let data = BoundedInput.ReadFile(cachePath, MaximumCacheBytes, "Vulkan pipeline cache")
      let span = ReadOnlySpan[uint8](data)
      if data.Length < HeaderBytes
        || BinaryPrimitives.ReadUInt32LittleEndian(span.Slice(HeaderSizeOffset, 4)) != uint32(HeaderBytes)
        || BinaryPrimitives.ReadUInt32LittleEndian(span.Slice(HeaderVersionOffset, 4)) != PipelineCacheHeaderVersionOne
        || BinaryPrimitives.ReadUInt32LittleEndian(span.Slice(HeaderVendorOffset, 4)) != vendorId
        || BinaryPrimitives.ReadUInt32LittleEndian(span.Slice(HeaderDeviceOffset, 4)) != deviceId
        || !MemoryExtensions.SequenceEqual[uint8](span.Slice(HeaderUuidOffset, PipelineCacheUuidBytes), ReadOnlySpan[uint8](uuid)) {
          return Array.Empty[uint8]()
        }
      return data
    } catch (error Exception) {
      return Array.Empty[uint8]()
    }
  }

  internal func Persist() {
    var snapshot ([]uint8)? = nil
    var length int32 = 0
    cacheGate.EnterReadLock()
    try {
      if !disposed {
        let snap = SnapshotCacheData()
        snapshot = snap.Item1
        length = snap.Item2
      }
    } finally {
      cacheGate.ExitReadLock()
    }
    if let bytes = snapshot {
      WriteSnapshotToDisk(bytes, length)
    }
  }

  private func SnapshotCacheData() (([]uint8)?, int32) {
    if !persistenceEnabled || cache == VkPipelineCache.Null || cachePath == "" {
      return (nil, 0)
    }
    try {
      var size nuint = 0u
      let getData = dispatch.vkGetPipelineCacheData
      if getData(device, cache, &size, nil) != VkConstants.VK_SUCCESS
        || size < nuint(HeaderBytes) || size > nuint(MaximumCacheBytes) {
          return (nil, 0)
        }
      let data = [int32(size)]uint8
      fixed pinned *uint8 = data {
        var written = size
        let result = getData(device, cache, &written, *void(pinned))
        if result != VkConstants.VK_SUCCESS || written < nuint(HeaderBytes) || written > nuint(data.Length) {
          return (nil, 0)
        }
        return (data, int32(written))
      }
    } catch (error Exception) {
      return (nil, 0)
    }
  }

  private func WriteSnapshotToDisk(data []uint8, length int32) {
    lock (persistGate) {
      try {
        let slice = ReadOnlySpan[uint8](data, 0, length)
        let digest = SHA256.HashData(slice)
        if let previous = lastPersistedDigest && MemoryExtensions.SequenceEqual[uint8](previous.AsSpan(), digest.AsSpan()) {
          return
        }
        WriteAtomically(slice)
        lastPersistedDigest = digest
        lock (metricsGate) { persistedBytes = int64(length) }
      } catch (error Exception) {
      } finally {
        RemoveObsoleteCaches()
      }
    }
  }

  private func WriteAtomically(data ReadOnlySpan[uint8]) {
    let directory = Path.GetDirectoryName(cachePath) ?? ""
    if directory == "" { return }
    Directory.CreateDirectory(directory)
    let temporaryPath = cachePath + "." + Environment.ProcessId.ToString() + "." + Guid.NewGuid().ToString("N") + ".tmp"
    try {
      {
        using let stream = FileStream(temporaryPath, FileMode.Create, FileAccess.Write, FileShare.None)
        stream.Write(data)
      }
      File.Move(temporaryPath, cachePath, true)
    } finally {
      try {
        if File.Exists(temporaryPath) { File.Delete(temporaryPath) }
      } catch (cleanup Exception) { }
    }
  }

  private func RemoveObsoleteCaches() {
    try {
      let directory = Path.GetDirectoryName(cachePath) ?? ""
      if directory == "" { return }
      let cutoff = DateTime.UtcNow.AddDays(-float64(CacheRetentionDays))
      let current = Path.GetFileName(cachePath)
      for path in Directory.EnumerateFiles(directory, CacheSchema + "-*" + CacheExtension, SearchOption.TopDirectoryOnly) {
        try {
          let name = Path.GetFileName(path)
          if !IsOwnedCacheFile(name)
            || String.Equals(name, current, StringComparison.OrdinalIgnoreCase)
            || File.GetLastWriteTimeUtc(path) >= cutoff {
              continue
            }
          File.Delete(path)
        } catch (error Exception) { }
      }
    } catch (error Exception) { }
  }

  private func IsOwnedCacheFile(name string) bool {
    let prefixLen = CacheSchema.Length + 1
    let dash1 = prefixLen + 8
    let dash2 = dash1 + 9
    let dash3 = dash2 + 9
    let dash4 = dash3 + 1 + PipelineCacheUuidBytes * 2
    let hexEnd = dash4 + 1 + ManifestDigestHexChars
    let expectedLength = hexEnd + CacheExtension.Length
    if name.Length != expectedLength
      || !name.StartsWith(CacheSchema + "-", StringComparison.Ordinal)
      || !name.EndsWith(CacheExtension, StringComparison.Ordinal) {
        return false
      }
    for i in prefixLen ... hexEnd {
      let c = name[i]
      if i == dash1 || i == dash2 || i == dash3 || i == dash4 {
        if c != '-' { return false }
      } else if !Char.IsAsciiHexDigit(c) {
        return false
      }
    }
    return true
  }

  private func DisposeCore(save bool) {
    var snapshot ([]uint8)? = nil
    var length int32 = 0
    cacheGate.EnterWriteLock()
    try {
      if disposed { return }
      disposed = true
      if save {
        let snap = SnapshotCacheData()
        snapshot = snap.Item1
        length = snap.Item2
      }
      if cache != VkPipelineCache.Null {
        let destroy = dispatch.vkDestroyPipelineCache
        destroy(device, cache, nil)
        if let recorder = FrameRecorder.Current {
          recorder.Resource(FrameResourceKind.PipelineCache,
            recorder.NativeResource(FrameResourceKind.PipelineCache, uint64(device), cache.Raw, remove: true),
            VulkanDiagnosticEventIds.PipelineDestroy, "pipeline.cache.destroy", device: uint64(device))
        }
        if let accounting = objectAccounting { accounting.Release() }
        cache = VkPipelineCache.Null
      }
    } finally {
      cacheGate.ExitWriteLock()
    }
    if let bytes = snapshot {
      WriteSnapshotToDisk(bytes, length)
    }
  }

  internal func DisposeAfterDeviceLoss() -> DisposeCore(false)

  public func Dispose() -> DisposeCore(true)

  shared {
    private func TicksToNanoseconds(ticks int64) int64 ->
      int64(float64(ticks) * NanosecondsPerSecond / float64(Stopwatch.Frequency))
  }
}
