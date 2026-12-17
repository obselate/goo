package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading

internal data struct SharedImageFileKey(
  Path string, WriteUtcTicks int64, FileLength int64, MaxEncodedBytes int32, MaxPixelsPerSide int32,
  MaxDecodedBytes int32, ColorManaged bool, StrictColorProfile bool, TargetWidth int32, TargetHeight int32
) { }

internal data struct SharedImageFileCacheEntry(
  Source ImageSource, Bytes int32, Node LinkedListNode[SharedImageFileKey]
) { }

internal sealed class SharedImageFileCache(maxDecodedBytes int32, maxEntries int32) : IDisposable {
  shared { internal let Shared SharedImageFileCache = SharedImageFileCache(67108864, 128) }
  private let gate object = Object()
  private let entries Dictionary[SharedImageFileKey, SharedImageFileCacheEntry] =
    Dictionary[SharedImageFileKey, SharedImageFileCacheEntry]()
  private let lru LinkedList[SharedImageFileKey] = LinkedList[SharedImageFileKey]()
  private var usedBytes int32

  private func reuseLocked(key SharedImageFileKey, trace bool) ImageSource? {
    if !entries.TryGetValue(key, out var e) { return nil }
    if !Object.ReferenceEquals(e.Node, lru.Last) {
      lru.Remove(e.Node)
      lru.AddLast(e.Node)
    }
    if trace {
      if let rec = FrameRecorder.Current {
        rec.Publish(FrameTraceRecord{
          Kind: FrameTraceKind.Instant, Ticks: Stopwatch.GetTimestamp() - rec.Origin,
          ThreadId: Environment.CurrentManagedThreadId, Category: VulkanDiagnosticCategories.Resource,
          ResourceId: e.Source.ProfileIdentity(rec), ResourceKind: int32(FrameResourceKind.ImageSource),
          ResourceGeneration: 1uL, Source: "image.cache.reuse", Validity: "available"
        })
      }
    }
    return e.Source.RetainSource()
  }

  internal func Load(path string, o ImageDecodeOptions, token CancellationToken) ImageSource {
    if String.IsNullOrWhiteSpace(path) { throw ArgumentException("Image path required", "path") }
    token.ThrowIfCancellationRequested()
    let canonical = System.IO.Path.GetFullPath(path)
    var key SharedImageFileKey?
    try {
      let info = FileInfo(canonical)
      if info.Exists {
        let kp = OperatingSystem.IsWindows() ? canonical.ToUpperInvariant() : canonical
        key = SharedImageFileKey(kp, info.LastWriteTimeUtc.Ticks, info.Length, o.MaxEncodedBytes,
          o.MaxPixelsPerSide, o.MaxDecodedBytes, o.ColorManaged, o.StrictColorProfile,
          o.TargetWidth ?? 0, o.TargetHeight ?? 0)
      }
    } catch (_ Exception) { }
    if let k = key { lock gate { if let hit = reuseLocked(k, true) { return hit } } }
    let dec = RasterImageDecoder.Load(canonical, o, token)
    guard let k = key else { return dec }
    lock gate {
      if let hit = reuseLocked(k, false) {
        dec.Dispose()
        return hit
      }
      let bytes = dec.Width * dec.Height * 4
      if bytes <= 0 || bytes > maxDecodedBytes { return dec }
      var cur = lru.First
      while cur != nil && (entries.Count >= maxEntries || bytes > maxDecodedBytes - usedBytes) {
        let node = cur
        cur = node.Next
        let e = entries[node.Value]
        if !e.Source.CacheOnly { continue }
        usedBytes -= e.Bytes
        entries.Remove(node.Value)
        lru.Remove(node)
        e.Source.Dispose()
      }
      if bytes <= maxDecodedBytes - usedBytes && entries.Count < maxEntries {
        entries.Add(k, SharedImageFileCacheEntry(dec.RetainSource(), bytes, lru.AddLast(k)))
        usedBytes += bytes
      }
    }
    return dec
  }

  public func Dispose() {
    lock gate {
      for (_, v) in entries { v.Source.Dispose() }
      entries.Clear()
      lru.Clear()
      usedBytes = 0
    }
  }
}
