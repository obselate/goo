package Goo

import System

/// Describes the modifier keys for one input event as a compact 1-byte bitmask.
public struct KeyModifiers : IEquatable[KeyModifiers] {
  internal let Bits uint8

  internal init(bits uint8) {
    Bits = bits
  }

  /// Reports whether Alt is pressed.
  public prop HasAlt bool { get -> (Bits & uint8(1)) != uint8(0) }
  /// Reports whether Shift is pressed.
  public prop HasShift bool { get -> (Bits & uint8(2)) != uint8(0) }
  /// Reports whether Ctrl is pressed.
  public prop HasCtrl bool { get -> (Bits & uint8(4)) != uint8(0) }
  /// Reports whether Super is pressed.
  public prop HasSuper bool { get -> (Bits & uint8(8)) != uint8(0) }
  /// Reports whether Super on macOS or Ctrl on other systems is held, regardless of other modifiers.
  public prop HasPrimary bool { get -> InputPolicy.Mac ? HasSuper : HasCtrl }

  /// Reports whether all modifier flags in flag are set.
  public func HasFlag(flag KeyModifiers) bool -> (Bits & flag.Bits) == flag.Bits

  /// Inverts modifier flags within the 4 defined modifier bits.
  public func Complement() KeyModifiers -> KeyModifiers(uint8(~Bits & uint8(15)))

  /// Reports whether this modifier set equals another.
  public func Equals(other KeyModifiers) bool -> Bits == other.Bits

  /// Reports whether this modifier set equals another object.
  public override func Equals(obj object?) bool -> if obj is KeyModifiers other { Bits == other.Bits } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> Bits.GetHashCode()

  shared {
    /// Gets a value with no modifier keys pressed.
    public prop None KeyModifiers { get -> KeyModifiers(uint8(0)) }
    /// Gets the Alt modifier flag.
    public prop Alt KeyModifiers { get -> KeyModifiers(uint8(1)) }
    /// Gets the Shift modifier flag.
    public prop Shift KeyModifiers { get -> KeyModifiers(uint8(2)) }
    /// Gets the Ctrl modifier flag.
    public prop Ctrl KeyModifiers { get -> KeyModifiers(uint8(4)) }
    /// Gets the Super (Command/Windows) modifier flag.
    public prop Super KeyModifiers { get -> KeyModifiers(uint8(8)) }
    /// Gets Super on macOS or Ctrl on other systems, evaluated when read.
    public prop Primary KeyModifiers {
      get -> InputPolicy.Mac ? Super : Ctrl
    }

    internal func FromFlags(alt bool, shift bool, ctrl bool, superKey bool) KeyModifiers {
      var mask = uint8(0)
      if alt { mask = uint8(mask | uint8(1)) }
      if shift { mask = uint8(mask | uint8(2)) }
      if ctrl { mask = uint8(mask | uint8(4)) }
      if superKey { mask = uint8(mask | uint8(8)) }
      return KeyModifiers(mask)
    }
  }
}

/// Reports whether two modifier sets are equal.
public func (left KeyModifiers) operator == (right KeyModifiers) bool -> left.Equals(right)

/// Reports whether two modifier sets differ.
public func (left KeyModifiers) operator != (right KeyModifiers) bool -> !left.Equals(right)

/// Inverts modifier flags within the 4 defined modifier bits.
public func (value KeyModifiers) operator ~ () KeyModifiers -> value.Complement()

/// Combines two modifier sets.
public func (left KeyModifiers) operator | (right KeyModifiers) KeyModifiers -> KeyModifiers(uint8(left.Bits | right.Bits))

/// Intersects two modifier sets.
public func (left KeyModifiers) operator & (right KeyModifiers) KeyModifiers -> KeyModifiers(uint8(left.Bits & right.Bits))
