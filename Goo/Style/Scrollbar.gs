package Goo

import System

/// Controls when a built-in scrollbar axis is visible.
public enum ScrollbarVisibility {
  /// Shows while scrolling or hovering and fades out after HideDelay.
  Auto;
  /// Always visible while the axis can scroll.
  Always;
  /// Never drawn or hit-tested.
  Hidden;
}

/// Describes the appearance, geometry, and timing of one built-in scrollbar axis.
public class Scrollbar : IEquatable[Scrollbar] {
  private var frozenOwner Type?
  private var visibility ScrollbarVisibility
  private var reserveSpace bool
  private var thickness float64
  private var thumbThickness float64?
  private var radius float64?
  private var inset float64
  private var hitThickness float64
  private var minThumbLength float64
  private var thumbColor Color
  private var thumbHoverColor Color?
  private var thumbActiveColor Color?
  private var trackColor Color
  private var trackHoverColor Color?
  private var hideDelay TimeSpan
  private var fadeDuration TimeSpan

  internal func Freeze(owner Type, depth int32) {
    if frozenOwner != nil { return }
    frozenOwner = owner
  }

  private func CheckMutable() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  /// Gets or sets when the scrollbar is shown.
  public prop Visibility ScrollbarVisibility {
    get -> visibility
    set {
      CheckMutable()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Visibility") }
      visibility = value
    }
  }

  /// Gets or sets whether the overflowing content reserves a gutter for the scrollbar.
  public prop ReserveSpace bool {
    get -> reserveSpace
    set {
      CheckMutable()
      reserveSpace = value
    }
  }

  /// Gets or sets the track thickness in logical pixels.
  public prop Thickness float64 {
    get -> thickness
    set {
      CheckMutable()
      thickness = checkedScrollbarValue(value, "Thickness", true)
    }
  }

  /// Gets or sets the optional thumb thickness in logical pixels. Nil matches Thickness.
  public prop ThumbThickness float64? {
    get -> thumbThickness
    set {
      CheckMutable()
      thumbThickness = if let v = value { checkedScrollbarValue(v, "ThumbThickness", true) } else { nil }
    }
  }

  /// Gets or sets the corner radius in logical pixels. Nil uses half the thumb thickness (pill).
  public prop Radius float64? {
    get -> radius
    set {
      CheckMutable()
      radius = if let v = value { checkedScrollbarValue(v, "Radius", false) } else { nil }
    }
  }

  /// Gets or sets the inset from the content edge in logical pixels.
  public prop Inset float64 {
    get -> inset
    set {
      CheckMutable()
      inset = checkedScrollbarValue(value, "Inset", false)
    }
  }

  /// Gets or sets the pointer hit thickness in logical pixels.
  public prop HitThickness float64 {
    get -> hitThickness
    set {
      CheckMutable()
      hitThickness = checkedScrollbarValue(value, "HitThickness", false)
    }
  }

  /// Gets or sets the minimum thumb length in logical pixels.
  public prop MinThumbLength float64 {
    get -> minThumbLength
    set {
      CheckMutable()
      minThumbLength = checkedScrollbarValue(value, "MinThumbLength", true)
    }
  }

  /// Gets or sets the resting thumb color.
  public prop ThumbColor Color {
    get -> thumbColor
    set {
      CheckMutable()
      thumbColor = value
    }
  }

  /// Gets or sets the hovered thumb color. Nil uses ThumbColor.
  public prop ThumbHoverColor Color? {
    get -> thumbHoverColor
    set {
      CheckMutable()
      thumbHoverColor = value
    }
  }

  /// Gets or sets the dragged thumb color. Nil uses ThumbHoverColor or ThumbColor.
  public prop ThumbActiveColor Color? {
    get -> thumbActiveColor
    set {
      CheckMutable()
      thumbActiveColor = value
    }
  }

  /// Gets or sets the resting track color.
  public prop TrackColor Color {
    get -> trackColor
    set {
      CheckMutable()
      trackColor = value
    }
  }

  /// Gets or sets the hovered track color. Nil uses TrackColor.
  public prop TrackHoverColor Color? {
    get -> trackHoverColor
    set {
      CheckMutable()
      trackHoverColor = value
    }
  }

  /// Gets or sets the delay before automatic hiding begins.
  public prop HideDelay TimeSpan {
    get -> hideDelay
    set {
      CheckMutable()
      checkedScrollbarValue(value.TotalMilliseconds, "HideDelay", false)
      hideDelay = value
    }
  }

  /// Gets or sets the fade duration after automatic hiding begins.
  public prop FadeDuration TimeSpan {
    get -> fadeDuration
    set {
      CheckMutable()
      checkedScrollbarValue(value.TotalMilliseconds, "FadeDuration", false)
      fadeDuration = value
    }
  }

  /// Creates a scrollbar descriptor with default overlay geometry and colors.
  public init() {
    visibility = ScrollbarVisibility.Auto
    reserveSpace = false
    thickness = 6.0
    thumbThickness = nil
    radius = nil
    inset = 2.0
    hitThickness = 12.0
    minThumbLength = 24.0
    thumbColor = Color.Rgba(128, 128, 128, 115)
    thumbHoverColor = nil
    thumbActiveColor = nil
    trackColor = Color.Transparent
    trackHoverColor = nil
    hideDelay = TimeSpan.FromMilliseconds(1000.0)
    fadeDuration = TimeSpan.FromMilliseconds(250.0)
  }

  /// Creates a copy of another scrollbar descriptor.
  public init(basedOn Scrollbar) {
    if Object.ReferenceEquals(basedOn, nil) { throw ArgumentNullException("basedOn") }
    visibility = basedOn.visibility
    reserveSpace = basedOn.reserveSpace
    thickness = basedOn.thickness
    thumbThickness = basedOn.thumbThickness
    radius = basedOn.radius
    inset = basedOn.inset
    hitThickness = basedOn.hitThickness
    minThumbLength = basedOn.minThumbLength
    thumbColor = basedOn.thumbColor
    thumbHoverColor = basedOn.thumbHoverColor
    thumbActiveColor = basedOn.thumbActiveColor
    trackColor = basedOn.trackColor
    trackHoverColor = basedOn.trackHoverColor
    hideDelay = basedOn.hideDelay
    fadeDuration = basedOn.fadeDuration
  }

  /// Reports whether another scrollbar has equal visual and timing settings.
  public func Equals(other Scrollbar?) bool -> sameScrollbar(this, other)

  /// Reports whether an object is an equal scrollbar.
  public override func Equals(obj object?) bool -> if obj is Scrollbar other { sameScrollbar(this, other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 {
    var h = HashCode()
    h.Add(int32(visibility))
    h.Add(reserveSpace)
    h.Add(thickness)
    h.Add(thumbThickness)
    h.Add(radius)
    h.Add(inset)
    h.Add(hitThickness)
    h.Add(minThumbLength)
    h.Add(thumbColor)
    h.Add(thumbHoverColor)
    h.Add(thumbActiveColor)
    h.Add(trackColor)
    h.Add(trackHoverColor)
    h.Add(hideDelay)
    h.Add(fadeDuration)
    return h.ToHashCode()
  }

  shared {
    private let defaultPreset Scrollbar = createDefault()
    private let hiddenPreset Scrollbar = createHidden()
    private let alwaysPreset Scrollbar = createAlways()
    private let gutterPreset Scrollbar = createGutter()

    private func createDefault() Scrollbar {
      let s = Scrollbar{
        ThumbHoverColor: Color.Rgba(128, 128, 128, 175),
        ThumbActiveColor: Color.Rgba(128, 128, 128, 220),
        TrackHoverColor: Color.Rgba(128, 128, 128, 30),
      }
      s.Freeze(typeof(Scrollbar), 0)
      return s
    }

    private func createHidden() Scrollbar {
      let s = Scrollbar{ Visibility: ScrollbarVisibility.Hidden }
      s.Freeze(typeof(Scrollbar), 0)
      return s
    }

    private func createAlways() Scrollbar {
      let s = Scrollbar{
        Visibility: ScrollbarVisibility.Always,
        ThumbHoverColor: Color.Rgba(128, 128, 128, 175),
        ThumbActiveColor: Color.Rgba(128, 128, 128, 220),
        TrackHoverColor: Color.Rgba(128, 128, 128, 30),
      }
      s.Freeze(typeof(Scrollbar), 0)
      return s
    }

    private func createGutter() Scrollbar {
      let s = Scrollbar{
        Visibility: ScrollbarVisibility.Always,
        ReserveSpace: true,
        Thickness: 10.0,
        ThumbThickness: 6.0,
        Inset: 0.0,
        ThumbHoverColor: Color.Rgba(128, 128, 128, 175),
        ThumbActiveColor: Color.Rgba(128, 128, 128, 220),
        TrackHoverColor: Color.Rgba(128, 128, 128, 30),
      }
      s.Freeze(typeof(Scrollbar), 0)
      return s
    }

    /// Gets the default auto-hiding overlay scrollbar.
    public prop Default Scrollbar { get -> defaultPreset }
    /// Gets a hidden scrollbar preset.
    public prop Hidden Scrollbar { get -> hiddenPreset }
    /// Gets an always-visible overlay scrollbar preset.
    public prop Always Scrollbar { get -> alwaysPreset }
    /// Gets an always-visible gutter scrollbar preset that reserves layout space.
    public prop Gutter Scrollbar { get -> gutterPreset }
  }
}

/// Reports whether two scrollbars are equal.
public func (left Scrollbar?) operator == (right Scrollbar?) bool -> sameScrollbar(left, right)

/// Reports whether two scrollbars differ.
public func (left Scrollbar?) operator != (right Scrollbar?) bool -> !sameScrollbar(left, right)

internal class ScrollbarNodeValues {
  internal var X Scrollbar?
  internal var Y Scrollbar?
}

internal class ScrollbarStyles {
  shared {
    internal func Remove(n Node) {
      if let rare = n.RareStyle {
        rare.Scrollbar = nil
        NodeRareStyle.Prune(n)
      }
    }

    internal func GetX(n Node) Scrollbar? -> n.RareStyle?.Scrollbar?.X
    internal func GetY(n Node) Scrollbar? -> n.RareStyle?.Scrollbar?.Y
    internal func EffectiveX(n Node) Scrollbar -> n.RareStyle?.Scrollbar?.X ?? Scrollbar.Default
    internal func EffectiveY(n Node) Scrollbar -> n.RareStyle?.Scrollbar?.Y ?? Scrollbar.Default
    internal func GetVisibilityX(n Node) ScrollbarVisibility -> EffectiveX(n).Visibility
    internal func GetVisibilityY(n Node) ScrollbarVisibility -> EffectiveY(n).Visibility

    private func prune(n Node, existing ScrollbarNodeValues) {
      if existing.X == nil && existing.Y == nil { Remove(n) }
    }

    internal func SetX(n Node, value Scrollbar?) {
      if let existing = n.RareStyle?.Scrollbar {
        existing.X = value
        prune(n, existing)
      } else if let next = value {
        NodeRareStyle.Ensure(n).Scrollbar = ScrollbarNodeValues{ X: next }
      }
    }

    internal func SetY(n Node, value Scrollbar?) {
      if let existing = n.RareStyle?.Scrollbar {
        existing.Y = value
        prune(n, existing)
      } else if let next = value {
        NodeRareStyle.Ensure(n).Scrollbar = ScrollbarNodeValues{ Y: next }
      }
    }
  }
}

internal func checkedScrollbarValue(value float64, name string, positive bool) float64 {
  if Double.IsNaN(value) || Double.IsInfinity(value) || value > float64(Single.MaxValue)
    || value < 0.0 || (positive && value == 0.0) {
    throw ArgumentOutOfRangeException(name)
  }
  return value
}

internal func sameScrollbar(left Scrollbar?, right Scrollbar?) bool {
  if Object.ReferenceEquals(left, right) { return true }
  guard let a = left, let b = right else { return false }
  return a.Visibility == b.Visibility
    && a.ReserveSpace == b.ReserveSpace
    && a.Thickness == b.Thickness
    && a.ThumbThickness == b.ThumbThickness
    && a.Radius == b.Radius
    && a.Inset == b.Inset
    && a.HitThickness == b.HitThickness
    && a.MinThumbLength == b.MinThumbLength
    && a.ThumbColor == b.ThumbColor
    && a.ThumbHoverColor == b.ThumbHoverColor
    && a.ThumbActiveColor == b.ThumbActiveColor
    && a.TrackColor == b.TrackColor
    && a.TrackHoverColor == b.TrackHoverColor
    && a.HideDelay == b.HideDelay
    && a.FadeDuration == b.FadeDuration
}
