package Goo

import System
import System.Collections.Generic
import System.Threading

internal data struct TextFontMetrics(Ascent float32, Descent float32)
internal data struct TextPoint(X float32, Y float32)

internal sealed class TypefaceResource {
  shared { private var nextId uint64 }

  private var refs int32 = 1
  private var disposed bool

  internal let Id uint64 = Interlocked.Increment(ref nextId)
  internal let Path string?
  internal let FaceIndex uint32
  internal let Font VulkanTextFont
  internal let Family string
  internal let IsRegistered bool
  internal prop HeapByteSize int64 { get -> Font.HeapByteSize }
  internal prop IsDisposed bool { get { lock (this) { return disposed } } }

  internal init(family string, bytes FontData, faceIndex uint32,
    variations ([]VulkanTextVariation)?, sourceId uint64, systemWeight int32? = nil) {
    ArgumentNullException.ThrowIfNull(family)
    if bytes.Length == 0 { throw ArgumentException("Font bytes are empty", "bytes") }
    Family = family
    IsRegistered = sourceId != 0uL
    Path = bytes.Path
    FaceIndex = faceIndex
    Font = VulkanTextFont(bytes, 1024u, faceIndex, variations, family, systemWeight)
  }

  internal func Profile(recorder FrameRecorder) {
    lock (this) { if !disposed { Font.Profile(recorder, true) } }
  }

  internal func Lease() TypefaceLease ->
    TryLease() ?? throw ObjectDisposedException("TypefaceResource")

  internal func TryLease() TypefaceLease? {
    lock (this) {
      if disposed { return nil }
      refs++
      return TypefaceLease(this)
    }
  }

  internal func Release() {
    var last = false
    lock (this) {
      if disposed { return }
      refs--
      last = refs == 0
      disposed = last
    }
    if last { Font.Dispose() }
  }
}

internal sealed class TypefaceLease : IDisposable {
  private var resource TypefaceResource?

  internal init(resource TypefaceResource) { this.resource = resource }

  internal prop Resource TypefaceResource {
    get -> Volatile.Read(in resource) ?? throw ObjectDisposedException("TypefaceLease")
  }
  internal prop Provider VulkanTextProvider { get -> Resource.Font }
  internal prop Family string { get -> Resource.Family }

  internal func Duplicate() TypefaceLease {
    lock (this) {
      guard let v = resource else { throw ObjectDisposedException("TypefaceLease") }
      return v.Lease()
    }
  }

  public func Dispose() {
    var cur TypefaceResource?
    lock (this) {
      cur = resource
      Volatile.Write(ref resource, nil)
    }
    cur?.Release()
  }
}

internal sealed class ShapedRun : IDisposable {
  internal prop Text string { get; set; }
  internal prop Family string { get; set; }
  internal prop Glyphs []uint32 { get; set; }
  internal prop Points []TextPoint { get; set; }
  internal prop Clusters []uint32 { get; set; }
  internal prop LogicalStart int32 { get; set; }
  internal prop RightToLeft bool { get; set; }
  internal prop VisualStart float32 { get; set; }
  internal prop VisualEnd float32 { get; set; }
  internal prop Provider VulkanTextProvider {
    get -> directProvider ?? typefaceLease?.Provider ?? throw ObjectDisposedException("ShapedRun")
  }
  private let typefaceLease TypefaceLease?
  private let directProvider VulkanTextProvider?
  private var disposed bool

  internal init(text string, family string, glyphs []uint32, points []TextPoint,
    clusters []uint32, logicalStart int32, rightToLeft bool, visualStart float32,
    visualEnd float32, lease TypefaceLease?, provider VulkanTextProvider? = nil) {
    Text = text
    Family = family
    Glyphs = glyphs
    Points = points
    Clusters = clusters
    LogicalStart = logicalStart
    RightToLeft = rightToLeft
    VisualStart = visualStart
    VisualEnd = visualEnd
    typefaceLease = lease
    directProvider = provider
  }

  internal func Slice(start int32, end int32) ShapedRun? {
    let gs = List[uint32]()
    let ps = List[TextPoint]()
    let cs = List[uint32]()
    var first = -1
    var last = -1
    var g = 0
    while g < Clusters.Length {
      let next = TextSubNextClusterGlyph(Clusters, g)
      let abs = LogicalStart + int32(Clusters[g])
      if abs >= start && abs < end {
        if first < 0 { first = g }
        last = next
        for i in g ... next {
          gs.Add(Glyphs[i])
          ps.Add(Points[i])
          cs.Add(Clusters[i])
        }
      }
      g = next
    }
    if gs.Count == 0 { return nil }
    let l = GlyphEdge(first)
    let r = GlyphEdge(last)
    return ShapedRun(Text, Family, gs.ToArray(), ps.ToArray(), cs.ToArray(), LogicalStart,
      RightToLeft, RightToLeft ? r : l, RightToLeft ? l : r, typefaceLease?.Duplicate(), directProvider)
  }

  internal func GlyphEdge(g int32) float32 ->
    g == 0 ? MathF.Min(VisualStart, VisualEnd)
      : g < Points.Length ? Points[g].X : MathF.Max(VisualStart, VisualEnd)

  public func Dispose() {
    if disposed { return }
    disposed = true
    typefaceLease?.Dispose()
  }
}

internal sealed class ShapedText : IDisposable {
  private let runs List[ShapedRun]
  private let text string
  private var geometry TextGeometry?
  private var disposed bool

  internal prop Width float32 { get; set; }
  internal prop Ascent float32 { get; set; }
  internal prop Descent float32 { get; set; }
  internal prop RightToLeft bool { get; set; }
  internal prop HasRightToLeftRun bool { get; set; }
  internal prop Runs IReadOnlyList[ShapedRun] { get -> runs }
  internal prop HasMissingGlyph bool { get -> runs.Exists(r -> Array.IndexOf(r.Glyphs, 0u) >= 0) }
  internal prop GlyphCount int32 {
    get {
      var n = 0
      for r in runs { n += r.Glyphs.Length }
      return n
    }
  }

  internal init(text string, runs List[ShapedRun], width float32, ascent float32,
    descent float32, rightToLeft bool) {
    this.text = text
    this.runs = runs
    Width = width
    Ascent = ascent
    Descent = descent
    RightToLeft = rightToLeft
    HasRightToLeftRun = runs.Exists(r -> r.RightToLeft)
  }

  internal func Slice(start int32, end int32) ShapedText {
    let from = Math.Clamp(start, 0, text.Length)
    let to = Math.Clamp(end, from, text.Length)
    let selected = List[ShapedRun]()
    for r in runs { if let slice = r.Slice(from, to) { selected.Add(slice) } }
    return ShapedText(text, selected, Width, Ascent, Descent, RightToLeft)
  }

  internal func CaretX(index int32, affinity int32) float32 -> Geometry().CaretX(index, affinity)
  internal func HitTest(x float32, inside bool = false) TextHit -> Geometry().HitTest(x, inside)
  internal func MoveCaret(index int32, affinity int32, delta int32) TextHit ->
    Geometry().Move(index, affinity, delta)
  internal func LineEdge(end bool) TextHit -> Geometry().LineEdge(end)
  internal func Collapse(index int32, affinity int32, anchorIndex int32, anchorAffinity int32,
    delta int32) TextHit -> Geometry().Collapse(index, affinity, anchorIndex, anchorAffinity, delta)
  internal func SelectionRects(start int32, end int32) []float32 -> Geometry().SelectionRects(start, end)
  internal func SelectionRectCount(start int32, end int32) int32 ->
    Geometry().SelectionRectCount(start, end)
  internal func CopySelectionRects(start int32, end int32, rectOffset int32,
    destination Span[float32]) int32 ->
    Geometry().CopySelectionRects(start, end, rectOffset, destination)

  public func Dispose() {
    if disposed { return }
    disposed = true
    for r in runs { r.Dispose() }
  }

  private func Geometry() TextGeometry {
    lock (this) {
      geometry ??= TextGeometry.Build(text, runs, Width, RightToLeft)
      return geometry!!
    }
  }
}
