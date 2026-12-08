package Goo

/// Selects how replaced, vector, or background content fits inside its destination box.
public enum ContentFit {
  /// Scales uniformly to fit entirely inside the box while preserving aspect ratio.
  Contain;
  /// Scales uniformly to cover the box while preserving aspect ratio, clipping overflow.
  Cover;
  /// Stretches non-uniformly to fill the box.
  Fill;
  /// Paints at intrinsic size without scaling.
  None;
}
