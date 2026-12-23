package Goo

import System
import System.Collections.Generic

/// Identifies a cardinal direction for spatial focus navigation.
public enum FocusDirection {
  /// Move focus upward.
  Up = 0;
  /// Move focus downward.
  Down = 1;
  /// Move focus to the left.
  Left = 2;
  /// Move focus to the right.
  Right = 3;
}

/// Configures directional focus opt-in and explicit neighbor overrides on an element.
public struct FocusNavigation : IEquatable[FocusNavigation] {
  /// Gets or initializes whether unmodified arrow keys move focus within this subtree.
  /// Nil inherits from ancestors or WindowInput.DirectionalFocus.
  public prop Directional bool? { get; init; }
  /// Gets or initializes an explicit focus target when moving upward from this element.
  public prop Up ElementHandle? { get; init; }
  /// Gets or initializes an explicit focus target when moving downward from this element.
  public prop Down ElementHandle? { get; init; }
  /// Gets or initializes an explicit focus target when moving left from this element.
  public prop Left ElementHandle? { get; init; }
  /// Gets or initializes an explicit focus target when moving right from this element.
  public prop Right ElementHandle? { get; init; }

  /// Initializes an empty directional focus configuration.
  public init() { }

  /// Initializes a directional focus configuration with an optional subtree opt-in and neighbor overrides.
  /// @param directional True to enable directional arrow navigation in this subtree, false to disable it, or nil to inherit.
  /// @param up Explicit upward neighbor override.
  /// @param down Explicit downward neighbor override.
  /// @param left Explicit leftward neighbor override.
  /// @param right Explicit rightward neighbor override.
  public init(
    directional bool?,
    up ElementHandle? = nil,
    down ElementHandle? = nil,
    left ElementHandle? = nil,
    right ElementHandle? = nil
  ) {
    Directional = directional
    Up = up
    Down = down
    Left = left
    Right = right
  }

  internal prop IsEmpty bool {
    get -> Directional == nil && Up == nil && Down == nil && Left == nil && Right == nil
  }

  internal func Neighbor(direction FocusDirection) ElementHandle? -> switch direction {
    case FocusDirection.Up: Up
    case FocusDirection.Down: Down
    case FocusDirection.Left: Left
    case FocusDirection.Right: Right
    default: nil
  }

  /// Reports whether this configuration equals another.
  public func Equals(other FocusNavigation) bool ->
    Directional == other.Directional
      && Object.ReferenceEquals(Up, other.Up)
      && Object.ReferenceEquals(Down, other.Down)
      && Object.ReferenceEquals(Left, other.Left)
      && Object.ReferenceEquals(Right, other.Right)

  /// Reports whether this configuration equals another object.
  public override func Equals(obj object?) bool -> obj is FocusNavigation o && Equals(o)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Directional, Up, Down, Left, Right)
}

/// Reports whether two directional focus configurations are equal.
public func (left FocusNavigation) operator == (right FocusNavigation) bool -> left.Equals(right)

/// Reports whether two directional focus configurations differ.
public func (left FocusNavigation) operator != (right FocusNavigation) bool -> !left.Equals(right)

internal shared class DirectionalFocus {
  private const EdgeEpsilon float64 = 0.5
  private const CrossAxisWeight float64 = 13.0

  internal func ValidateDirection(direction FocusDirection) {
    if int32(direction) < int32(FocusDirection.Up) || int32(direction) > int32(FocusDirection.Right) {
      throw ArgumentOutOfRangeException("direction")
    }
  }

  internal func DirectionForKey(key Key) FocusDirection? -> switch key {
    case Key.Up: FocusDirection.Up
    case Key.Down: FocusDirection.Down
    case Key.Left: FocusDirection.Left
    case Key.Right: FocusDirection.Right
    default: nil
  }

  internal func IsEnabled(start Node?, windowEnabled bool) bool {
    var cur = start
    while let n = cur {
      if let nav = InputCallbacks.FocusNavigation(n), let enabled = nav.Directional {
        return enabled
      }
      cur = n.Parent
    }
    return windowEnabled
  }

  internal func ResolveOverride(
    current Node,
    scopeRoot Node,
    direction FocusDirection,
    canFocus Func[Node, bool]
  ) Node? {
    guard let nav = InputCallbacks.FocusNavigation(current),
      let handle = nav.Neighbor(direction),
      let target = handle.AttachedNode() else { return nil }
    if target == current || !ElementHandles.Owns(target, handle) { return nil }
    if !canFocus(target) || !FocusScopes.Contains(scopeRoot, target) { return nil }
    return target
  }

  private func isLeafCandidate(cand Node, candidates IReadOnlyList[Node]) bool {
    for i in 0 ... candidates.Count {
      let other = candidates[i]
      if other != cand && FocusScopes.Contains(cand, other) { return false }
    }
    return true
  }

  internal func FindInitial(candidates IReadOnlyList[Node]) Node? {
    for i in 0 ... candidates.Count {
      if isLeafCandidate(candidates[i], candidates) { return candidates[i] }
    }
    return candidates.Count > 0 ? candidates[0] : nil
  }

  internal func FindNext(
    current Node,
    candidates IReadOnlyList[Node],
    direction FocusDirection
  ) Node? {
    let src = TransformGeometry.BoundsToWindow(current)
    if !isFiniteRect(src) { return nil }
    let sL = float64(src.X)
    let sT = float64(src.Y)
    let sR = sL + Math.Max(0.0, float64(src.W))
    let sB = sT + Math.Max(0.0, float64(src.H))
    let sCx = (sL + sR) * 0.5
    let sCy = (sT + sB) * 0.5

    var best Node?
    var bestScore = Double.PositiveInfinity
    var bestMajor = Double.PositiveInfinity
    var bestCenter = Double.PositiveInfinity

    for i in 0 ... candidates.Count {
      let cand = candidates[i]
      if cand == current || FocusScopes.Contains(cand, current) || FocusScopes.Contains(current, cand) {
        continue
      }
      let r = TransformGeometry.BoundsToWindow(cand)
      if !isFiniteRect(r) || r.W <= 0.0F || r.H <= 0.0F { continue }
      let cL = float64(r.X)
      let cT = float64(r.Y)
      let cR = cL + float64(r.W)
      let cB = cT + float64(r.H)
      if !isCandidate(sL, sT, sR, sB, cL, cT, cR, cB, direction) { continue }

      let major = majorDistance(sL, sT, sR, sB, cL, cT, cR, cB, direction)
      let minor = minorDistance(sCx, sCy, cL, cT, cR, cB, direction)
      let score = CrossAxisWeight * minor * minor + major * major
      let centerDelta = switch direction {
        case FocusDirection.Up, FocusDirection.Down: Math.Abs(sCx - (cL + cR) * 0.5)
        default: Math.Abs(sCy - (cT + cB) * 0.5)
      }

      let better = score < bestScore - 1e-6
        || (Math.Abs(score - bestScore) <= 1e-6
          && (major < bestMajor - 1e-6
            || (Math.Abs(major - bestMajor) <= 1e-6 && centerDelta < bestCenter - 1e-6)))
      if better {
        best = cand
        bestScore = score
        bestMajor = major
        bestCenter = centerDelta
      }
    }
    if best != nil { return best }
    return findDescendantEntry(current, candidates, direction)
  }

  private func findDescendantEntry(
    current Node,
    candidates IReadOnlyList[Node],
    direction FocusDirection
  ) Node? {
    var best Node?
    var bestPrimary = Double.PositiveInfinity
    var bestSecondary = Double.PositiveInfinity
    for i in 0 ... candidates.Count {
      let cand = candidates[i]
      if cand == current || !FocusScopes.Contains(current, cand) || !isLeafCandidate(cand, candidates) {
        continue
      }
      let r = TransformGeometry.BoundsToWindow(cand)
      if !isFiniteRect(r) || r.W <= 0.0F || r.H <= 0.0F { continue }
      let (primary, secondary) = switch direction {
        case FocusDirection.Down: (float64(r.Y), float64(r.X))
        case FocusDirection.Up: (-float64(r.Y + r.H), float64(r.X))
        case FocusDirection.Right: (float64(r.X), float64(r.Y))
        case FocusDirection.Left: (-float64(r.X + r.W), float64(r.Y))
        default: (Double.PositiveInfinity, Double.PositiveInfinity)
      }
      if primary < bestPrimary - 1e-6
        || (Math.Abs(primary - bestPrimary) <= 1e-6 && secondary < bestSecondary - 1e-6) {
        best = cand
        bestPrimary = primary
        bestSecondary = secondary
      }
    }
    return best
  }

  private func isFiniteRect(r TransformBounds) bool ->
    Single.IsFinite(r.X) && Single.IsFinite(r.Y) && Single.IsFinite(r.W) && Single.IsFinite(r.H)

  private func isCandidate(
    sL float64, sT float64, sR float64, sB float64,
    cL float64, cT float64, cR float64, cB float64,
    direction FocusDirection
  ) bool -> switch direction {
    case FocusDirection.Left: (sR > cR || sL >= cR - EdgeEpsilon) && sL > cL + EdgeEpsilon
    case FocusDirection.Right: (sL < cL || sR <= cL + EdgeEpsilon) && sR < cR - EdgeEpsilon
    case FocusDirection.Up: (sB > cB || sT >= cB - EdgeEpsilon) && sT > cT + EdgeEpsilon
    case FocusDirection.Down: (sT < cT || sB <= cT + EdgeEpsilon) && sB < cB - EdgeEpsilon
    default: false
  }

  private func majorDistance(
    sL float64, sT float64, sR float64, sB float64,
    cL float64, cT float64, cR float64, cB float64,
    direction FocusDirection
  ) float64 -> switch direction {
    case FocusDirection.Left: Math.Max(0.0, sL - cR)
    case FocusDirection.Right: Math.Max(0.0, cL - sR)
    case FocusDirection.Up: Math.Max(0.0, sT - cB)
    case FocusDirection.Down: Math.Max(0.0, cT - sB)
    default: Double.PositiveInfinity
  }

  private func minorDistance(
    sCx float64, sCy float64,
    cL float64, cT float64, cR float64, cB float64,
    direction FocusDirection
  ) float64 -> switch direction {
    case FocusDirection.Up, FocusDirection.Down: Math.Abs(sCx - Math.Clamp(sCx, cL, cR))
    default: Math.Abs(sCy - Math.Clamp(sCy, cT, cB))
  }
}
