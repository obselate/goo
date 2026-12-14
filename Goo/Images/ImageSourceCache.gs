package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading
import System.Threading.Tasks

/// Identifies one local image path and its source pixel density per logical layout unit.
internal struct ImageVariant : IEquatable[ImageVariant] {
  /// Gets the canonical local file path.
  public prop Path string { get; }
  /// Gets the positive finite source pixels per logical unit.
  public prop PixelsPerUnit float64 { get; }

  /// Creates a raster variant such as logo@2x.png with density 2.
  /// @param path The local file path.
  /// @param pixelsPerUnit The positive finite source pixels per logical unit.
  public init(path string, pixelsPerUnit float64) {
    if String.IsNullOrWhiteSpace(path) { throw ArgumentException("A local image path is required", "path") }
    if !Double.IsFinite(pixelsPerUnit) || pixelsPerUnit <= 0.0 { throw ArgumentOutOfRangeException("pixelsPerUnit") }
    Path = System.IO.Path.GetFullPath(path)
    PixelsPerUnit = pixelsPerUnit
  }

  /// Reports whether this variant equals another.
  public func Equals(other ImageVariant) bool ->
    String.Equals(Path, other.Path, StringComparison.Ordinal) && PixelsPerUnit.Equals(other.PixelsPerUnit)

  /// Reports whether this variant equals another object.
  public override func Equals(obj object?) bool -> if obj is ImageVariant other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Path, PixelsPerUnit)
}

/// Reports whether two image variants are equal.
internal func (left ImageVariant) operator == (right ImageVariant) bool -> left.Equals(right)

/// Reports whether two image variants differ.
internal func (left ImageVariant) operator != (right ImageVariant) bool -> !left.Equals(right)

/// Contains an independently disposable image owner and its selected pixel density.
internal struct ImageVariantMatch : IEquatable[ImageVariantMatch] {
  /// Gets the independently disposable image source.
  public prop Source ImageSource { get; init; }
  /// Gets the selected pixel density per logical unit.
  public prop PixelsPerUnit float64 { get; init; }

  /// Initializes a matched image variant result.
  public init(source ImageSource, pixelsPerUnit float64) {
    Source = source
    PixelsPerUnit = pixelsPerUnit
  }

  /// Reports whether this match equals another.
  public func Equals(other ImageVariantMatch) bool ->
    Object.Equals(Source, other.Source) && PixelsPerUnit.Equals(other.PixelsPerUnit)

  /// Reports whether this match equals another object.
  public override func Equals(obj object?) bool -> if obj is ImageVariantMatch other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Source, PixelsPerUnit)
}

/// Reports whether two image variant matches are equal.
internal func (left ImageVariantMatch) operator == (right ImageVariantMatch) bool -> left.Equals(right)

/// Reports whether two image variant matches differ.
internal func (left ImageVariantMatch) operator != (right ImageVariantMatch) bool -> !left.Equals(right)

internal sealed class ImageCacheEntry {
  internal let Source ImageSource
  internal let Bytes int32
  internal let Node LinkedListNode[string]

  internal init(source ImageSource, bytes int32, node LinkedListNode[string]) {
    Source = source
    Bytes = bytes
    Node = node
  }
}

internal sealed class InFlightImageLoad {
  internal let Task Task[ImageSource]
  internal let Cancellation CancellationTokenSource
  internal var Waiters int32 = 1

  internal init(task Task[ImageSource], cancellation CancellationTokenSource) {
    Task = task
    Cancellation = cancellation
  }
}

/// Loads local PNG, JPEG, GIF, and WebP assets outside painting and shares immutable decoded pixels.
/// Distinct paths decode in parallel while concurrent loads for the same path share one decode.
/// Each result is an independently disposable owner. Mounted leases survive both result and cache disposal.
internal class ImageSourceCache : IDisposable {
  private const MaxVariants int32 = 64
  private let gate object = Object()
  private let shutdown CancellationTokenSource = CancellationTokenSource()
  private let stopping CancellationToken
  private let entries Dictionary[string, ImageCacheEntry]
  private let inFlight Dictionary[string, InFlightImageLoad]
  private let lru LinkedList[string] = LinkedList[string]()
  private let maxBytes int32
  private let maxEntries int32
  private let options ImageDecodeOptions
  private var usedBytes int32
  private var disposed bool

  /// Creates a cache bounded by decoded RGBA bytes and unique paths.
  /// Default budget is 64 MiB and 128 paths with default ImageDecodeOptions.
  public init(maxDecodedBytes int32 = 67108864, maxEntries int32 = 128,
    options ImageDecodeOptions? = nil) {
    if maxDecodedBytes <= 0 { throw ArgumentOutOfRangeException("maxDecodedBytes") }
    if maxEntries <= 0 { throw ArgumentOutOfRangeException("maxEntries") }
    maxBytes = maxDecodedBytes
    this.maxEntries = maxEntries
    this.options = options ?? ImageDecodeOptions.Default
    stopping = shutdown.Token
    let comparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal
    entries = Dictionary[string, ImageCacheEntry](comparer)
    inFlight = Dictionary[string, InFlightImageLoad](comparer)
  }

  /// Loads a local raster image with cancellation before reading, during validation, and
  /// before publication. Cancellation affects only this caller. Distinct paths decode concurrently
  /// and concurrent loads for the same path share one decode.
  public func LoadAsync(path string, cancellationToken CancellationToken = default(CancellationToken)) Task[ImageSource] {
    if String.IsNullOrWhiteSpace(path) {
      return Task.FromException[ImageSource](ArgumentException("A local image path is required", "path"))
    }
    if cancellationToken.IsCancellationRequested { return Task.FromCanceled[ImageSource](cancellationToken) }
    if stopping.IsCancellationRequested { return Task.FromCanceled[ImageSource](stopping) }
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

  /// Selects and loads the best-matching raster variant for the given window metrics.
  /// Selects the smallest density at least as large as the effective window scale, else the largest.
  /// @param variants Up to 64 variants with distinct densities and matching logical dimensions.
  /// @param metrics The current WindowMetrics snapshot.
  /// @param cancellationToken Cancels only this caller.
  /// @returns The owned selected image source and its PixelsPerUnit.
  public func LoadVariantAsync(variants IReadOnlyList[ImageVariant], metrics WindowMetrics,
    cancellationToken CancellationToken = default(CancellationToken)) Task[ImageVariantMatch] {
      let scale = Math.Max(metrics.DisplayScaleX, metrics.DisplayScaleY) * float64(metrics.UiScale)
      return LoadVariantAsync(variants, scale, cancellationToken)
    }

  /// Selects and loads the best-matching raster variant for a positive finite pixel scale.
  /// @param variants Up to 64 variants with distinct densities and matching logical dimensions.
  /// @param scale The positive finite effective pixel scale.
  /// @param cancellationToken Cancels only this caller.
  /// @returns The owned selected image source and its PixelsPerUnit.
  public async func LoadVariantAsync(variants IReadOnlyList[ImageVariant], scale float64,
    cancellationToken CancellationToken = default(CancellationToken)) ImageVariantMatch {
      if Object.ReferenceEquals(variants, nil) { throw ArgumentNullException("variants") }
      if variants.Count == 0 || variants.Count > MaxVariants { throw ArgumentOutOfRangeException("variants") }
      if !Double.IsFinite(scale) || scale <= 0.0 {
        throw InvalidOperationException("Window pixel scale is unavailable")
      }
      var selected = variants[0]
      for i in 0 ... variants.Count {
        let variant = variants[i]
        if String.IsNullOrWhiteSpace(variant.Path) || !Double.IsFinite(variant.PixelsPerUnit) || variant.PixelsPerUnit <= 0.0 {
          throw ArgumentException("Each variant must specify a path and positive density", "variants")
        }
        for j in 0 ... i {
          if variants[j].PixelsPerUnit == variant.PixelsPerUnit {
            throw ArgumentException("Variant densities must be distinct", "variants")
          }
        }
        if (variant.PixelsPerUnit >= scale
            && (selected.PixelsPerUnit < scale || variant.PixelsPerUnit < selected.PixelsPerUnit))
          || (selected.PixelsPerUnit < scale && variant.PixelsPerUnit > selected.PixelsPerUnit) {
            selected = variant
          }
      }
      let source = await LoadAsync(selected.Path, cancellationToken).ConfigureAwait(false)
      let width = float64(source.Width) / selected.PixelsPerUnit
      let height = float64(source.Height) / selected.PixelsPerUnit
      let tolerance = 0.5 / selected.PixelsPerUnit
      var mismatch = false
      lock gate {
        for variant in variants {
          if variant.PixelsPerUnit == selected.PixelsPerUnit { continue }
          var siblingPath string
          try { siblingPath = System.IO.Path.GetFullPath(variant.Path) } catch (_ Exception) { continue }
          if entries.TryGetValue(siblingPath, out var sibling) {
            let siblingWidth = float64(sibling.Source.Width) / variant.PixelsPerUnit
            let siblingHeight = float64(sibling.Source.Height) / variant.PixelsPerUnit
            let siblingTolerance = 0.5 / variant.PixelsPerUnit
            if Math.Abs(width - siblingWidth) > tolerance + siblingTolerance
              || Math.Abs(height - siblingHeight) > tolerance + siblingTolerance {
                mismatch = true
                break
              }
          }
        }
      }
      if mismatch {
        source.Dispose()
        throw InvalidDataException("Variants must have the same logical size")
      }
      return ImageVariantMatch(source, selected.PixelsPerUnit)
    }

  private async func loadSlowAsync(canonical string, cancellationToken CancellationToken) ImageSource {
    var pending InFlightImageLoad
    lock gate {
      if disposed { throw OperationCanceledException(if stopping.IsCancellationRequested { stopping } else { CancellationToken(true) }) }
      if let hit = tryReuseLocked(canonical) { return hit }
      if inFlight.TryGetValue(canonical, out var active) {
        active.Waiters++
        pending = active
      } else {
        evictUnused(0)
        if entries.Count + inFlight.Count >= maxEntries {
          throw InvalidOperationException("Image cache path budget is full")
        }
        let loadCts = CancellationTokenSource.CreateLinkedTokenSource(stopping)
        let task = Task.Run[ImageSource](() -> LoadIntoCache(canonical, loadCts.Token), loadCts.Token)
        pending = InFlightImageLoad(task, loadCts)
        inFlight[canonical] = pending
      }
    }
    var cancelled = false
    try {
      let cached = await pending.Task.WaitAsync(cancellationToken).ConfigureAwait(false)
      lock gate {
        if disposed { throw OperationCanceledException(stopping) }
        if entries.TryGetValue(canonical, out var entry) {
          touchLocked(entry)
          return entry.Source.RetainSource()
        }
      }
      return cached.RetainSource()
    } catch (error OperationCanceledException) {
      cancelled = true
      rethrow
    } finally {
      var disposeCts CancellationTokenSource? = nil
      lock gate {
        pending.Waiters--
        if pending.Waiters == 0 {
          if inFlight.TryGetValue(canonical, out var active) && Object.ReferenceEquals(active, pending) {
            inFlight.Remove(canonical)
          }
          if cancelled && !pending.Task.IsCompleted {
            try { pending.Cancellation.Cancel() } catch (_ ObjectDisposedException) { }
          }
          if pending.Task.IsCompleted { disposeCts = pending.Cancellation }
        }
      }
      if let cts = disposeCts { cts.Dispose() }
    }
  }

  private func LoadIntoCache(path string, token CancellationToken) ImageSource {
    token.ThrowIfCancellationRequested()
    let decoded = RasterImageDecoder.Load(path, options, token)
    var accepted = false
    try {
      token.ThrowIfCancellationRequested()
      lock gate {
        if disposed { throw OperationCanceledException(stopping) }
        if entries.TryGetValue(path, out var existing) {
          touchLocked(existing)
          return existing.Source
        }
        let bytes = decoded.Width * decoded.Height * 4
        if bytes <= maxBytes { evictUnused(bytes) }
        if bytes > maxBytes - usedBytes { throw InvalidOperationException("Image cache decoded byte budget is full") }
        if entries.Count >= maxEntries {
          evictUnused(0)
          if entries.Count >= maxEntries { throw InvalidOperationException("Image cache path budget is full") }
        }
        let node = lru.AddLast(path)
        entries.Add(path, ImageCacheEntry(decoded, bytes, node))
        usedBytes += bytes
        accepted = true
        return decoded
      }
    } finally {
      lock gate {
        if inFlight.TryGetValue(path, out var active) {
          if active.Waiters == 0 {
            inFlight.Remove(path)
            active.Cancellation.Dispose()
          }
        }
      }
      if !accepted { decoded.Dispose() }
    }
  }

  private func touchLocked(entry ImageCacheEntry) {
    if !Object.ReferenceEquals(entry.Node, lru.Last) {
      lru.Remove(entry.Node)
      lru.AddLast(entry.Node)
    }
  }

  private func tryReuseLocked(path string) ImageSource? {
    if !entries.TryGetValue(path, out var entry) { return nil }
    touchLocked(entry)
    if let recorder = FrameRecorder.Current {
      recorder.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Instant, Ticks: Stopwatch.GetTimestamp() - recorder.Origin,
        ThreadId: Environment.CurrentManagedThreadId, Category: VulkanDiagnosticCategories.Resource,
        ResourceId: entry.Source.ProfileIdentity(recorder), ResourceKind: int32(FrameResourceKind.ImageSource),
        ResourceGeneration: 1uL, Source: "image.cache.reuse", Validity: "available",
      })
    }
    return entry.Source.RetainSource()
  }

  private func evictUnused(bytes int32) {
    var current = lru.First
    while current != nil && (entries.Count >= maxEntries || bytes > maxBytes - usedBytes) {
      let node = current
      let next = node.Next
      let path = node.Value
      let entry = entries[path]
      if !entry.Source.CacheOnly {
        current = next
        continue
      }
      usedBytes -= entry.Bytes
      entries.Remove(path)
      lru.Remove(node)
      entry.Source.Dispose()
      current = next
    }
  }

  /// Cancels queued/in-flight loads and releases cached owners. Existing returned
  /// sources and mounted leases remain valid. Repeated disposal is harmless.
  public func Dispose() {
    lock gate {
      if disposed { return }
      disposed = true
      for entry in entries.Values { entry.Source.Dispose() }
      entries.Clear()
      lru.Clear()
      inFlight.Clear()
      usedBytes = 0
    }
    shutdown.Cancel()
  }
}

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

internal sealed class SharedImageFileCache {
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
}
