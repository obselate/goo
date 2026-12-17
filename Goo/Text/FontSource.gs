package Goo

import System
import System.Collections.Generic

/// Stores one four-character font variation axis and value.
public struct FontVariation : IEquatable[FontVariation] {
  private var tag string?

  /// Gets or initializes the four-character variation axis tag.
  public prop Tag string { get -> tag ?? ""; init -> tag = value }
  /// Gets or initializes the axis value.
  public prop Value float32 { get; init }

  /// Initializes a font variation axis and value.
  public init(tag string, value float32) {
    this.tag = tag
    Value = value
  }

  /// Reports whether this variation equals another.
  public func Equals(other FontVariation) bool ->
    String.Equals(Tag, other.Tag, StringComparison.Ordinal) && Value == other.Value

  /// Reports whether this variation equals another object.
  public override func Equals(obj object?) bool -> obj is FontVariation other && Equals(other)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Tag, Value)
}

/// Reports whether two font variations are equal.
public func (left FontVariation) operator == (right FontVariation) bool -> left.Equals(right)

/// Reports whether two font variations are not equal.
public func (left FontVariation) operator != (right FontVariation) bool -> !left.Equals(right)

/// Owns one font face and its registration state.
public class FontSource : IDisposable {
  shared {
    private const MaxVariations int32 = 16

    /// Creates an unregistered font source backed by a read-only file mapping of at most 512 MiB.
    /// Do not change or truncate the file while the source or its text layouts are in use.
    /// Live sources for the same file share one read-only backing.
    public func FromPath(
      family string, path string, weight int32 = 400, italic bool = false,
      faceIndex int32 = 0, variations IReadOnlyList[FontVariation]? = nil
    ) FontSource -> FontSource(family, weight, italic, FontData.FromPath(path), faceIndex, variations)

    /// Creates an unregistered font source backed by native memory copied from bytes.
    public func FromMemory(
      family string, bytes ReadOnlySpan[uint8], weight int32 = 400, italic bool = false,
      faceIndex int32 = 0, variations IReadOnlyList[FontVariation]? = nil
    ) FontSource -> FontSource(family, weight, italic, FontData(bytes), faceIndex, variations)

    private func normalizeFamily(value string) string ->
      (value ?? throw ArgumentNullException("family")).Trim()

    internal func NormalizeFamilyKey(value string) string -> normalizeFamily(value).ToLowerInvariant()

    private func copyVariations(
      values IReadOnlyList[FontVariation]?
    ) ([]FontVariation, ([]VulkanTextVariation)?) {
      if values == nil || values.Count == 0 { return (Array.Empty[FontVariation](), nil) }
      if values.Count > MaxVariations { throw ArgumentOutOfRangeException("variations") }
      let (pub, nat) = ([values.Count]FontVariation, [values.Count]VulkanTextVariation)
      for i in 0 ... values.Count {
        let v = values[i]
        if v.Tag == nil || v.Tag.Length != 4 { throw ArgumentException("Variation tag length", "variations") }
        for ch in v.Tag { if uint32(ch) > 127u { throw ArgumentException("ASCII variation tag", "variations") } }
        if !Single.IsFinite(v.Value) { throw ArgumentException("Finite variation value", "variations") }
        pub[i] = v
        nat[i] = VulkanTextVariation{Tag: VulkanTextTag(v.Tag), Value: v.Value}
      }
      Array.Sort[FontVariation, VulkanTextVariation](pub, nat,
        Comparer[FontVariation].Create((a FontVariation, b FontVariation) -> String.CompareOrdinal(a.Tag, b.Tag)))
      for i in 0 ... (pub.Length - 1) {
        if pub[i].Tag == pub[i + 1].Tag { throw ArgumentException("Unique variation tags", "variations") }
      }
      return (pub, nat)
    }
  }

  private let gate object = Object()
  private var payload FontSourcePayload?
  private var registered bool
  private var disposed bool

  private init(
    family string, weight int32, italic bool, bytes FontData,
    faceIndex int32, variations IReadOnlyList[FontVariation]?
  ) {
    let canonical = normalizeFamily(family)
    if canonical.Length == 0 || canonical.Contains(",") { throw ArgumentException("Invalid family", "family") }
    if weight < 1 || weight > 1000 { throw ArgumentOutOfRangeException("weight") }
    if faceIndex < 0 { throw ArgumentOutOfRangeException("faceIndex") }
    if bytes.Length == 0 || bytes.Length > VulkanTextFont.MaxFontBytes {
      throw ArgumentOutOfRangeException("bytes")
    }
    Family = canonical
    FamilyKey = NormalizeFamilyKey(canonical)
    Weight = weight
    Italic = italic
    FaceIndex = faceIndex
    let (pub, nat) = copyVariations(variations)
    payload = FontSourcePayload(bytes, pub, nat)
    SourceId = FontRegistry.AllocateSourceId()
  }

  /// Gets the canonical family name.
  public prop Family string { get; }
  /// Gets the font weight.
  public prop Weight int32 { get; }
  /// Gets whether the font is italic.
  public prop Italic bool { get; }
  /// Gets the face index in the font bytes.
  public prop FaceIndex int32 { get; }
  /// Gets the validated font variations.
  public prop Variations IReadOnlyList[FontVariation] {
    get { lock (gate) { return Array.AsReadOnly(activePayload().Variations) } }
  }
  /// Gets whether the source is registered and usable.
  public prop IsRegistered bool { get { lock (gate) { return registered && !disposed } } }
  /// Gets whether the source has been disposed.
  public prop IsDisposed bool { get { lock (gate) { return disposed } } }

  /// Registers the source with Goo's font registry.
  public func Register() -> FontRegistry.Register(this)

  /// Releases the source and unregisters it when necessary.
  public func Dispose() {
    var remove bool
    lock (gate) {
      if disposed { return }
      disposed = true
      remove = registered
      registered = false
      payload = nil
    }
    if remove { FontRegistry.Unregister(this) }
  }

  internal prop FamilyKey string { get; }
  internal prop SourceId uint64 { get; }
  internal prop IsRegisteredInternal bool {
    get { lock (gate) { return registered && !disposed && payload != nil } }
  }

  private func activePayload() FontSourcePayload ->
    (disposed ? nil : payload) ?? throw ObjectDisposedException("FontSource")

  internal func MatchesRegistration(reg FontRegistration) bool {
    lock (gate) {
      let cur = activePayload()
      let count = cur.NativeVariations?.Length ?? 0
      if uint32(FaceIndex) != reg.FaceIndex || count != (reg.Variations?.Length ?? 0)
        || !cur.Bytes.Matches(reg.Bytes) { return false }
      for i in 0 ... count {
        let (l, r) = (cur.NativeVariations!![i], reg.Variations!![i])
        if l.Tag != r.Tag || l.Value != r.Value { return false }
      }
      return true
    }
  }

  internal func BeginRegistration(generation uint64) FontRegistration? {
    lock (gate) {
      let cur = activePayload()
      if registered { return nil }
      VulkanTextFont.ValidateFace(cur.Bytes, uint32(FaceIndex))
      registered = true
      return FontRegistration(
        Family, SourceId, generation, Weight, Italic, cur.Bytes, uint32(FaceIndex), cur.NativeVariations)
    }
  }
}

private sealed data class FontSourcePayload(
  Bytes FontData, Variations []FontVariation, NativeVariations ([]VulkanTextVariation)?
) { }

internal sealed data class FontRegistration(
  Family string, SourceId uint64, Generation uint64, Weight int32,
  Italic bool, Bytes FontData, FaceIndex uint32, Variations ([]VulkanTextVariation)?
) { }

internal sealed data class FontRegistryRevision(
  Generation uint64, Sources Dictionary[string, List[FontRegistration]])

internal shared class FontRegistry {
  private let gate object = Object()
  private let sources Dictionary[string, List[FontRegistration]] =
    Dictionary[string, List[FontRegistration]]()
  private var nextSourceId uint64 = 1uL
  private var generation uint64
  private var revision FontRegistryRevision?
  private var fallback FontRegistration?
  @ThreadStatic private var accepted FontRegistryRevision?
  internal event Changed Action

  internal func EnterFrame() FontRegistryRevision? {
    let prev = accepted
    lock (gate) {
      if revision == nil {
        let copy = Dictionary[string, List[FontRegistration]](sources.Count)
        for (f, regs) in sources { copy.Add(f, List[FontRegistration](regs)) }
        revision = FontRegistryRevision(generation, copy)
      }
      accepted = revision
    }
    return prev
  }

  internal func EnterLive() FontRegistryRevision? {
    let prev = accepted
    accepted = nil
    return prev
  }

  internal func ExitFrame(previous FontRegistryRevision?) -> accepted = previous

  internal prop Generation uint64 {
    get {
      if let frame = accepted { return frame.Generation }
      lock (gate) { return generation }
    }
  }

  internal func AllocateSourceId() uint64 {
    lock (gate) {
      return nextSourceId == uint64.MaxValue
        ? throw OverflowException("Font source identity exhausted") : nextSourceId++
    }
  }

  private func nextGen() uint64 ->
    generation == uint64.MaxValue ? throw OverflowException("Font registry generation exhausted")
      : generation + 1uL

  private func bump(next uint64) {
    generation = next
    revision = nil
  }

  internal func Register(source FontSource) {
    lock (gate) {
      if source.IsRegisteredInternal { return }
      let key = source.FamilyKey
      if sources.TryGetValue(key, out var values) {
        for cur in values {
          if cur.Weight == source.Weight && cur.Italic == source.Italic {
            if source.MatchesRegistration(cur) { return }
            throw InvalidOperationException("Font source already registered for family, weight, and style")
          }
        }
      }
      let next = nextGen()
      guard let reg = source.BeginRegistration(next) else { return }
      bump(next)
      if values == nil {
        values = List[FontRegistration]()
        sources.Add(key, values)
      }
      values.Add(reg)
    }
    Changed?.Invoke()
  }

  internal func Unregister(source FontSource) {
    var changed = false
    lock (gate) {
      if !sources.TryGetValue(source.FamilyKey, out var values) { return }
      let idx = values.FindIndex(v -> v.SourceId == source.SourceId)
      if idx >= 0 {
        values.RemoveAt(idx)
        if values.Count == 0 { sources.Remove(source.FamilyKey) }
        bump(nextGen())
        changed = true
      }
    }
    if changed { Changed?.Invoke() }
  }

  internal func SetFallback(source FontSource) {
    var updated = false
    lock (gate) {
      if fallback != nil { return }
      let next = nextGen()
      if let reg = source.BeginRegistration(next) {
        fallback = reg
        bump(next)
        updated = true
      }
    }
    if updated { Changed?.Invoke() }
  }

  internal func ResolveFallback() FontRegistration? { lock (gate) { return fallback } }

  internal func Resolve(family string, weight int32, italic bool) FontRegistration? {
    let key = FontSource.NormalizeFamilyKey(family)
    lock (gate) {
      if !(accepted?.Sources ?? sources).TryGetValue(key, out var values) { return nil }
      var (best, bestScore) = (cast[FontRegistration?](nil), Int64.MaxValue)
      for c in values {
        let score = (c.Italic == italic ? 0L : 1000000L) + Math.Abs(int64(c.Weight) - int64(weight))
        if best == nil || score < bestScore || (score == bestScore && c.SourceId < best.SourceId) {
          best = c
          bestScore = score
        }
      }
      return best
    }
  }
}
