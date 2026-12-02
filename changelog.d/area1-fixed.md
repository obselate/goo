## Fixed

- Validate enum bounds on `Style` enum setters and `Image.Fit`, reject negative `VirtualItem.Index` and `VirtualOutput.ItemCount`, guard null inputs on `Each`, `Color.Parse`, `Color.TryParse`, and `Gradient` constructors, and guard `NaN`, infinity, and division by zero on `Length` arithmetic.
- Fix `BoxShadow{}` equality with `BoxShadow{ OffsetX: 0 }` and normalize `-0.0` in `Length.GetHashCode()`.
- Fix Vulkan scene paint-cache culling of containers that mount empty before receiving children, and guard `PaintBinding` layers in pseudo-state delta resolution.
