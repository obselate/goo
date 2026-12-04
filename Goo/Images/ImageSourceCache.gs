package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading
import System.Threading.Tasks

/// Loads local PNG, JPEG, GIF, and WebP assets outside painting and shares immutable decoded pixels.
/// Each result is an independently disposable owner. Mounted leases survive both
/// result and cache disposal. Cache-only entries can be evicted in least-recently-used order.
/// A later load decodes an evicted path again and can read changed file content.
public class ImageSourceCache : IDisposable {
  private let gate object = Object()
  private let serial SemaphoreSlim = SemaphoreSlim(1, 1)
  private let shutdown CancellationTokenSource = CancellationTokenSource()
  private let stopping CancellationToken
  private let sources Dictionary[string, ImageSource]
  private let lastUse List[string] = List[string]()
  private let maxBytes int32
  private let maxEntries int32
  private let limits ImageDecodeLimits
  private var usedBytes int32
  private var disposed bool

  /// Creates a cache bounded by decoded RGBA bytes and unique paths.
  /// Limits must be positive; the default budget is 64 MiB and 128 paths.
  /// Each load uses the given decode limits, or the default limits when none are given.
  public init(maxDecodedBytes int32 = 67108864, maxEntries int32 = 128,
    limits ImageDecodeLimits? = nil) {
    if maxDecodedBytes <= 0 { throw ArgumentOutOfRangeException("maxDecodedBytes") }
    if maxEntries <= 0 { throw ArgumentOutOfRangeException("maxEntries") }
    maxBytes = maxDecodedBytes
    this.maxEntries = maxEntries
    this.limits = limits ?? ImageDecodeLimits.Default
    stopping = shutdown.Token
    sources = Dictionary[string, ImageSource](OperatingSystem.IsWindows()
      ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal)
  }

  /// Loads a local raster image and returns an owned source for Image.Source. Only the first frame is loaded.
  /// File, decoding, unsupported-format, and capacity errors fault the task.
  public func LoadAsync(path string) Task[ImageSource] -> LoadAsync(path, CancellationToken.None)

  /// Loads a local raster image with cancellation before reading, during validation, and
  /// before publication. Cancellation affects only this caller. Concurrent loads
  /// serialize decoding and reuse completed paths; failed loads can be retried.
  public func LoadAsync(path string, cancellationToken CancellationToken) Task[ImageSource] {
    if String.IsNullOrWhiteSpace(path) {
      return Task.FromException[ImageSource](ArgumentException("A local image path is required", "path"))
    }
    if cancellationToken.IsCancellationRequested {
      return Task.FromCanceled[ImageSource](cancellationToken)
    }
    if stopping.IsCancellationRequested {
      return Task.FromCanceled[ImageSource](stopping)
    }
    var canonical string
    try { canonical = System.IO.Path.GetFullPath(path) }
    catch (error Exception) { return Task.FromException[ImageSource](error) }
    lock gate {
      if disposed {
        return Task.FromCanceled[ImageSource](if stopping.IsCancellationRequested { stopping } else { CancellationToken(true) })
      }
      if let hit = tryReuseLocked(canonical) { return Task.FromResult(hit) }
    }
    return loadSlowAsync(canonical, cancellationToken)
  }

  private async func loadSlowAsync(canonical string, cancellationToken CancellationToken) ImageSource {
    using let linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, stopping)
    await serial.WaitAsync(linked.Token).ConfigureAwait(false)
    try {
      return await Task.Run[ImageSource](() -> Load(canonical, linked.Token), linked.Token).ConfigureAwait(false)
    } finally { serial.Release() }
  }

  private func tryReuseLocked(path string) ImageSource? {
    if !sources.TryGetValue(path, out var existing) { return nil }
    for index in 0 ... lastUse.Count {
      if sources.Comparer.Equals(lastUse[index], path) {
        lastUse.RemoveAt(index)
        break
      }
    }
    lastUse.Add(path)
    if let recorder = FrameRecorder.Current {
      recorder.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Instant, Ticks: Stopwatch.GetTimestamp() - recorder.Origin,
        ThreadId: Environment.CurrentManagedThreadId, Category: VulkanDiagnosticCategories.Resource,
        ResourceId: existing.ProfileIdentity(recorder), ResourceKind: int32(FrameResourceKind.ImageSource),
        ResourceGeneration: 1uL, Source: "image.cache.reuse", Validity: "available",
      })
    }
    return existing.RetainSource()
  }

  private func Load(path string, token CancellationToken) ImageSource {
    token.ThrowIfCancellationRequested()
    lock gate {
      if disposed { throw ObjectDisposedException("ImageSourceCache") }
      if let hit = tryReuseLocked(path) { return hit }
      evictUnused(0)
      if sources.Count >= maxEntries { throw InvalidOperationException("Image cache path budget is full") }
    }
    let decoded = RasterImageDecoder.Load(path, limits, token)
    var accepted = false
    try {
      token.ThrowIfCancellationRequested()
      lock gate {
        if disposed { throw ObjectDisposedException("ImageSourceCache") }
        let bytes = decoded.Width * decoded.Height * 4
        if bytes <= maxBytes { evictUnused(bytes) }
        if bytes > maxBytes - usedBytes { throw InvalidOperationException("Image cache decoded byte budget is full") }
        sources.Add(path, decoded)
        lastUse.Add(path)
        usedBytes += bytes
        accepted = true
        return decoded.RetainSource()
      }
    } finally { if !accepted { decoded.Dispose() } }
  }

  private func evictUnused(bytes int32) {
    var index int32
    while index < lastUse.Count && (sources.Count >= maxEntries || bytes > maxBytes - usedBytes) {
      let path = lastUse[index]
      let source = sources[path]
      if !source.CacheOnly {
        index++
        continue
      }
      usedBytes -= source.Width * source.Height * 4
      sources.Remove(path)
      lastUse.RemoveAt(index)
      source.Dispose()
    }
  }

  /// Cancels queued/in-flight loads and releases cached owners. Existing returned
  /// sources and mounted leases remain valid. Repeated disposal is harmless.
  public func Dispose() {
    lock gate {
      if disposed { return }
      disposed = true
      for source in sources.Values { source.Dispose() }
      sources.Clear()
      lastUse.Clear()
      usedBytes = 0
    }
    shutdown.Cancel()
  }
}
