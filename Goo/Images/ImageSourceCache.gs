package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading

internal struct SharedImageFileKey : IEquatable[SharedImageFileKey] {
  internal let Path string
  internal let WriteUtcTicks int64
  internal let FileLength int64
  internal let MaxEncodedBytes int32
  internal let MaxPixelsPerSide int32
  internal let MaxDecodedBytes int32
  internal let ColorManaged bool
  internal let StrictColorProfile bool
  internal let TargetWidth int32
  internal let TargetHeight int32

  internal init(path string, writeUtcTicks int64, fileLength int64, options ImageDecodeOptions) {
    Path = path
    WriteUtcTicks = writeUtcTicks
    FileLength = fileLength
    MaxEncodedBytes = options.MaxEncodedBytes
    MaxPixelsPerSide = options.MaxPixelsPerSide
    MaxDecodedBytes = options.MaxDecodedBytes
    ColorManaged = options.ColorManaged
    StrictColorProfile = options.StrictColorProfile
    TargetWidth = options.TargetWidth ?? 0
    TargetHeight = options.TargetHeight ?? 0
  }

  public func Equals(other SharedImageFileKey) bool {
    let comparison = if OperatingSystem.IsWindows() { StringComparison.OrdinalIgnoreCase } else { StringComparison.Ordinal }
    return String.Equals(Path, other.Path, comparison)
      && WriteUtcTicks == other.WriteUtcTicks
      && FileLength == other.FileLength
      && MaxEncodedBytes == other.MaxEncodedBytes
      && MaxPixelsPerSide == other.MaxPixelsPerSide
      && MaxDecodedBytes == other.MaxDecodedBytes
      && ColorManaged == other.ColorManaged
      && StrictColorProfile == other.StrictColorProfile
      && TargetWidth == other.TargetWidth
      && TargetHeight == other.TargetHeight
  }

  public override func Equals(obj object?) bool -> if obj is SharedImageFileKey other { Equals(other) } else { false }

  public override func GetHashCode() int32 {
    let comparer = if OperatingSystem.IsWindows() { StringComparer.OrdinalIgnoreCase } else { StringComparer.Ordinal }
    var hash = HashCode()
    hash.Add(Path, comparer)
    hash.Add(WriteUtcTicks)
    hash.Add(FileLength)
    hash.Add(MaxEncodedBytes)
    hash.Add(MaxPixelsPerSide)
    hash.Add(MaxDecodedBytes)
    hash.Add(ColorManaged)
    hash.Add(StrictColorProfile)
    hash.Add(TargetWidth)
    hash.Add(TargetHeight)
    return hash.ToHashCode()
  }
}

internal sealed class SharedImageFileCacheEntry {
  internal let Source ImageSource
  internal let Bytes int32
  internal let Node LinkedListNode[SharedImageFileKey]

  internal init(source ImageSource, bytes int32, node LinkedListNode[SharedImageFileKey]) {
    Source = source
    Bytes = bytes
    Node = node
  }
}

internal sealed class SharedImageFileCache : IDisposable {
  shared {
    internal let Shared SharedImageFileCache = SharedImageFileCache(67108864, 128)
  }

  private let gate object = Object()
  private let entries Dictionary[SharedImageFileKey, SharedImageFileCacheEntry] = Dictionary[SharedImageFileKey, SharedImageFileCacheEntry]()
  private let lru LinkedList[SharedImageFileKey] = LinkedList[SharedImageFileKey]()
  private let maxBytes int32
  private let maxEntries int32
  private var usedBytes int32

  internal init(maxDecodedBytes int32, maxEntries int32) {
    maxBytes = maxDecodedBytes
    this.maxEntries = maxEntries
  }

  internal func Load(path string, options ImageDecodeOptions, cancellationToken CancellationToken) ImageSource {
    if String.IsNullOrWhiteSpace(path) { throw ArgumentException("A local image path is required", "path") }
    cancellationToken.ThrowIfCancellationRequested()
    let canonical = System.IO.Path.GetFullPath(path)
    var hasKey = false
    var key = default(SharedImageFileKey)
    try {
      let info = FileInfo(canonical)
      if info.Exists {
        key = SharedImageFileKey(canonical, info.LastWriteTimeUtc.Ticks, info.Length, options)
        hasKey = true
      }
    } catch (_ Exception) { }

    if hasKey {
      lock gate {
        if entries.TryGetValue(key, out var existing) {
          touchLocked(existing)
          if let recorder = FrameRecorder.Current {
            recorder.Publish(FrameTraceRecord{
              Kind: FrameTraceKind.Instant, Ticks: Stopwatch.GetTimestamp() - recorder.Origin,
              ThreadId: Environment.CurrentManagedThreadId, Category: VulkanDiagnosticCategories.Resource,
              ResourceId: existing.Source.ProfileIdentity(recorder), ResourceKind: int32(FrameResourceKind.ImageSource),
              ResourceGeneration: 1uL, Source: "image.cache.reuse", Validity: "available",
            })
          }
          return existing.Source.RetainSource()
        }
      }
    }

    let decoded = RasterImageDecoder.Load(canonical, options, cancellationToken)
    if !hasKey { return decoded }

    lock gate {
      if entries.TryGetValue(key, out var existing) {
        touchLocked(existing)
        decoded.Dispose()
        return existing.Source.RetainSource()
      }
      let bytes = decoded.Width * decoded.Height * 4
      if bytes > 0 && bytes <= maxBytes {
        evictUnused(bytes)
        if bytes <= maxBytes - usedBytes && entries.Count < maxEntries {
          let cached = decoded.RetainSource()
          let node = lru.AddLast(key)
          entries.Add(key, SharedImageFileCacheEntry(cached, bytes, node))
          usedBytes += bytes
        }
      }
    }
    return decoded
  }

  private func touchLocked(entry SharedImageFileCacheEntry) {
    if !Object.ReferenceEquals(entry.Node, lru.Last) {
      lru.Remove(entry.Node)
      lru.AddLast(entry.Node)
    }
  }

  private func evictUnused(bytes int32) {
    var current = lru.First
    while current != nil && (entries.Count >= maxEntries || bytes > maxBytes - usedBytes) {
      let node = current
      let next = node.Next
      let key = node.Value
      let entry = entries[key]
      if !entry.Source.CacheOnly {
        current = next
        continue
      }
      usedBytes -= entry.Bytes
      entries.Remove(key)
      lru.Remove(node)
      entry.Source.Dispose()
      current = next
    }
  }

  public func Dispose() {
    lock gate {
      for pair in entries {
        pair.Value.Source.Dispose()
      }
      entries.Clear()
      lru.Clear()
      usedBytes = 0
    }
  }
}
