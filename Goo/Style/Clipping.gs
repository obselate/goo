package Goo

import System.Collections.Generic

internal sealed class NodeRareStyle {
  internal var Clip ClipPathValue?
  internal var Outline OutlineValue?
  internal var TextShadows []?BoxShadow
  internal var TextStroke TextStrokeValue?
  internal var Transform TransformValue?
  internal var Scrollbar ScrollbarNodeValues?
  internal var StackingOrder List[Node]?
  internal var ShaderEffect ShaderEffectBinding?
  internal var BackgroundImage BackgroundImageValue?
  internal var ImageSource ImageSourceBinding?
  internal var GpuSurface GpuSurfaceBinding?
  internal var Vector NodeVectorState?
  internal var OverflowFade OverflowFadeValue?

  internal prop IsEmpty bool {
    get -> Clip == nil && Outline == nil && TextShadows == nil
      && TextStroke == nil && Transform == nil && Scrollbar == nil && StackingOrder == nil
      && ShaderEffect == nil && BackgroundImage == nil && ImageSource == nil && GpuSurface == nil
      && Vector == nil && OverflowFade == nil
  }

  shared {
    internal func Ensure(n Node) NodeRareStyle {
      if let rare = n.RareStyle { return rare }
      let rare = NodeRareStyle()
      n.RareStyle = rare
      return rare
    }

    internal func Prune(n Node) {
      if let rare = n.RareStyle {
        if rare.IsEmpty { n.RareStyle = nil }
      }
    }
  }
}

internal class ClipPaths {
  shared {
    internal func Remove(n Node) {
      if let rare = n.RareStyle {
        rare.Clip = nil
        NodeRareStyle.Prune(n)
      }
      n.HasClipPath = false
    }

    // Nil means no clip. Fit-only state remains available through Fit.
    internal func Get(n Node) ClipPathValue? {
      if !n.HasClipPath { return nil }
      guard let value = n.RareStyle?.Clip else { return nil }
      return value.Path.CommandCount == 0 ? nil : value
    }

    internal func Path(n Node) VectorPath ->
      if let value = Get(n) { value.Path } else { VectorPath.Empty }

    internal func Fit(n Node) ContentFit ->
      if let value = n.RareStyle?.Clip { value.Fit } else { ContentFit.Fill }

    internal func FillRule(n Node) FillRule ->
      if let value = n.RareStyle?.Clip { value.FillRule } else { FillRule.NonZero }

    internal func SetPath(n Node, path VectorPath) {
      if let value = n.RareStyle?.Clip {
        value.Path = path
        n.HasClipPath = path.CommandCount != 0
        prune(n, value)
        return
      }
      if path.CommandCount == 0 {
        n.HasClipPath = false
        return
      }
      n.HasClipPath = true
      NodeRareStyle.Ensure(n).Clip = ClipPathValue{ Path: path, Fit: ContentFit.Fill, FillRule: FillRule.NonZero }
    }

    internal func SetFit(n Node, fit ContentFit) {
      if let value = n.RareStyle?.Clip {
        value.Fit = fit
        prune(n, value)
        return
      }
      if fit == ContentFit.Fill { return }
      NodeRareStyle.Ensure(n).Clip = ClipPathValue{ Fit: fit }
    }

    internal func SetFillRule(n Node, fillRule FillRule) {
      if let value = n.RareStyle?.Clip {
        value.FillRule = fillRule
        prune(n, value)
        return
      }
      if fillRule == FillRule.NonZero { return }
      NodeRareStyle.Ensure(n).Clip = ClipPathValue{ FillRule: fillRule }
    }

    private func prune(n Node, value ClipPathValue) {
      if value.Path.CommandCount != 0 || value.Fit != ContentFit.Fill || value.FillRule != FillRule.NonZero { return }
      if let rare = n.RareStyle {
        rare.Clip = nil
        NodeRareStyle.Prune(n)
      }
      n.HasClipPath = false
    }
  }
}

internal class ClipPathValue {
  internal var Path VectorPath
  internal var Fit ContentFit
  internal var FillRule FillRule

  internal init() {
    Path = VectorPath.Empty
    Fit = ContentFit.Fill
    FillRule = Goo.FillRule.NonZero
  }
}
