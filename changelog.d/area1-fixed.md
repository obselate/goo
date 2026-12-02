## Fixed

- Validate enum bounds on `Style` enum setters and `Image.Fit`, reject negative `VirtualItem.Index` and `VirtualOutput.ItemCount`, guard null inputs on `Each`, `Color.Parse`, `Color.TryParse`, and `Gradient` constructors, and guard `NaN`, infinity, and division by zero on `Length` arithmetic.
- Fix `BoxShadow{}` equality with `BoxShadow{ OffsetX: 0 }`, normalize `-0.0` in `Length.GetHashCode()`, and prevent calling `base.Mounted()` inside a `Cell.Mounted()` override from suppressing post-callback rebuilds.