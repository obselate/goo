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

private data struct ScrollbarState {
  internal var Visibility ScrollbarVisibility
  internal var ReserveSpace bool
  internal var Thickness float64
  internal var ThumbThickness float64?
  internal var Radius float64?
  internal var Inset float64
  internal var HitThickness float64
  internal var MinThumbLength float64
  internal var ThumbColor Color
  internal var ThumbHoverColor Color?
  internal var ThumbActiveColor Color?
  internal var TrackColor Color
  internal var TrackHoverColor Color?
  internal var HideDelay TimeSpan
  internal var FadeDuration TimeSpan
}

/// Describes the appearance, geometry, and timing of one built-in scrollbar axis.
public class Scrollbar : IEquatable[Scrollbar] {
  private var frozenOwner Type?
  private var s ScrollbarState = ScrollbarState{
    Visibility: ScrollbarVisibility.Auto, Thickness: 6.0, Inset: 2.0,
    HitThickness: 12.0, MinThumbLength: 24.0, ThumbColor: Color.Rgba(128, 128, 128, 115),
    TrackColor: Color.Transparent, HideDelay: TimeSpan.FromMilliseconds(1000.0),
    FadeDuration: TimeSpan.FromMilliseconds(250.0),
  }

  internal func Freeze(owner Type, depth int32) { frozenOwner ??= owner }

  private func checkMut() {
    if let owner = frozenOwner {
      throw InvalidOperationException(owner.Name + " modified after it was returned to Goo")
    }
  }

  private func chk(v float64, name string, pos bool) float64 {
    if !Double.IsFinite(v) || v > float64(Single.MaxValue) || v < 0.0 || (pos && v == 0.0) {
      throw ArgumentOutOfRangeException(name)
    }
    return v
  }
  private func setV[T any](ref slot T, v T) {
    checkMut()
    slot = v
  }
  private func setN(ref slot float64, v float64, name string, pos bool) {
    checkMut()
    slot = chk(v, name, pos)
  }
  private func setON(ref slot float64?, v float64?, name string, pos bool) {
    checkMut()
    slot = if let x = v { chk(x, name, pos) } else { nil }
  }
  private func setT(ref slot TimeSpan, v TimeSpan, name string) {
    checkMut()
    chk(v.TotalMilliseconds, name, false)
    slot = v
  }

  /// Gets or sets when the scrollbar is shown.
  public prop Visibility ScrollbarVisibility {
    get -> s.Visibility
    set {
      checkMut()
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Visibility") }
      s.Visibility = value
    }
  }
  /// Gets or sets whether the overflowing content reserves a gutter for the scrollbar.
  public prop ReserveSpace bool { get -> s.ReserveSpace set -> setV(ref s.ReserveSpace, value) }
  /// Gets or sets the track thickness in logical pixels.
  public prop Thickness float64 { get -> s.Thickness set -> setN(ref s.Thickness, value, "Thickness", true) }
  /// Gets or sets the optional thumb thickness in logical pixels. Nil matches Thickness.
  public prop ThumbThickness float64? {
    get -> s.ThumbThickness set -> setON(ref s.ThumbThickness, value, "ThumbThickness", true) }
  /// Gets or sets the corner radius in logical pixels. Nil uses half the thumb thickness (pill).
  public prop Radius float64? { get -> s.Radius set -> setON(ref s.Radius, value, "Radius", false) }
  /// Gets or sets the inset from the content edge in logical pixels.
  public prop Inset float64 { get -> s.Inset set -> setN(ref s.Inset, value, "Inset", false) }
  /// Gets or sets the pointer hit thickness in logical pixels.
  public prop HitThickness float64 {
    get -> s.HitThickness set -> setN(ref s.HitThickness, value, "HitThickness", false) }
  /// Gets or sets the minimum thumb length in logical pixels.
  public prop MinThumbLength float64 {
    get -> s.MinThumbLength set -> setN(ref s.MinThumbLength, value, "MinThumbLength", true) }
  /// Gets or sets the resting thumb color.
  public prop ThumbColor Color { get -> s.ThumbColor set -> setV(ref s.ThumbColor, value) }
  /// Gets or sets the hovered thumb color. Nil uses ThumbColor.
  public prop ThumbHoverColor Color? { get -> s.ThumbHoverColor set -> setV(ref s.ThumbHoverColor, value) }
  /// Gets or sets the dragged thumb color. Nil uses ThumbHoverColor or ThumbColor.
  public prop ThumbActiveColor Color? { get -> s.ThumbActiveColor set -> setV(ref s.ThumbActiveColor, value) }
  /// Gets or sets the resting track color.
  public prop TrackColor Color { get -> s.TrackColor set -> setV(ref s.TrackColor, value) }
  /// Gets or sets the hovered track color. Nil uses TrackColor.
  public prop TrackHoverColor Color? { get -> s.TrackHoverColor set -> setV(ref s.TrackHoverColor, value) }
  /// Gets or sets the delay before automatic hiding begins.
  public prop HideDelay TimeSpan { get -> s.HideDelay set -> setT(ref s.HideDelay, value, "HideDelay") }
  /// Gets or sets the fade duration after automatic hiding begins.
  public prop FadeDuration TimeSpan {
    get -> s.FadeDuration set -> setT(ref s.FadeDuration, value, "FadeDuration") }

  /// Creates a scrollbar descriptor with default overlay geometry and colors.
  public init() { }

  /// Creates a copy of another scrollbar descriptor.
  public init(basedOn Scrollbar) {
    ArgumentNullException.ThrowIfNull(basedOn, "basedOn")
    s = basedOn.s
  }

  /// Reports whether another scrollbar has equal visual and timing settings.
  public func Equals(other Scrollbar?) bool -> sameScrollbar(this, other)
  /// Reports whether an object is an equal scrollbar.
  public override func Equals(obj object?) bool ->
    if obj is Scrollbar other { sameScrollbar(this, other) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> s.GetHashCode()
  internal func sameState(other Scrollbar) bool -> s == other.s

  shared {
    private let defaultPreset Scrollbar = preset(ScrollbarVisibility.Auto, false, 6.0, nil, 2.0, true)
    private let hiddenPreset Scrollbar = preset(ScrollbarVisibility.Hidden, false, 6.0, nil, 2.0, false)
    private let alwaysPreset Scrollbar = preset(ScrollbarVisibility.Always, false, 6.0, nil, 2.0, true)
    private let gutterPreset Scrollbar = preset(ScrollbarVisibility.Always, true, 10.0, 6.0, 0.0, true)

    private func preset(vis ScrollbarVisibility, res bool, thick float64, thumb float64?, ins float64, hover bool) Scrollbar {
      let s = Scrollbar{
        Visibility: vis, ReserveSpace: res, Thickness: thick, ThumbThickness: thumb, Inset: ins,
      }
      if hover {
        s.ThumbHoverColor = Color.Rgba(128, 128, 128, 175)
        s.ThumbActiveColor = Color.Rgba(128, 128, 128, 220)
        s.TrackHoverColor = Color.Rgba(128, 128, 128, 30)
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
    internal func EffectiveX(n Node) Scrollbar -> GetX(n) ?? Scrollbar.Default
    internal func EffectiveY(n Node) Scrollbar -> GetY(n) ?? Scrollbar.Default
    internal func GetVisibilityX(n Node) ScrollbarVisibility -> EffectiveX(n).Visibility
    internal func GetVisibilityY(n Node) ScrollbarVisibility -> EffectiveY(n).Visibility
    internal func SetX(n Node, value Scrollbar?) { setAxis(n, true, value) }
    internal func SetY(n Node, value Scrollbar?) { setAxis(n, false, value) }

    private func setAxis(n Node, x bool, value Scrollbar?) {
      if let ex = n.RareStyle?.Scrollbar {
        if x { ex.X = value } else { ex.Y = value }
        if ex.X == nil && ex.Y == nil { Remove(n) }
      } else if let next = value {
        NodeRareStyle.Ensure(n).Scrollbar =
          x ? ScrollbarNodeValues{ X: next } : ScrollbarNodeValues{ Y: next }
      }
    }
  }
}

internal func sameScrollbar(left Scrollbar?, right Scrollbar?) bool ->
  Object.ReferenceEquals(left, right) || (left != nil && right != nil && left.sameState(right))
