## Fixed

- Fix `VulkanSceneCompiler` opacity isolation on `Shape` nodes with `UseCurrentColor` fills or strokes and on fused fill-plus-stroke leaf `Shape` nodes with `Opacity < 1`, preventing double-blending at stroke overlap edges.
- Validate `Enum.IsDefined` on `Shape.Fit`, `Shape.FillRule`, `Vector.Fit`, `VectorStroke` cap/join/effect, and `VectorNodeStyle` fill/clip rules, and validate null intervals in `DashPattern`.
