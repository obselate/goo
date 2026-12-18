package Goo

import System.Collections.Generic

internal sealed class NodeRareStyle {
  internal var Clip ClipPathValue?
  internal var Outline StrokeBoxValue?
  internal var TextShadows []?BoxShadow
  internal var TextStroke StrokeBoxValue?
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
    get -> Clip == nil && Outline == nil && TextShadows == nil && TextStroke == nil
      && Transform == nil && Scrollbar == nil && StackingOrder == nil && ShaderEffect == nil
      && BackgroundImage == nil && ImageSource == nil && GpuSurface == nil
      && Vector == nil && OverflowFade == nil
  }

  shared {
    internal func Ensure(n Node) NodeRareStyle -> n.RareStyle ??= NodeRareStyle()
    internal func Prune(n Node) { if let rare = n.RareStyle && rare.IsEmpty { n.RareStyle = nil } }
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

    internal func Get(n Node) ClipPathValue? ->
      n.HasClipPath && n.RareStyle?.Clip is ClipPathValue v && v.Path.CommandCount != 0 ? v : nil
    internal func Path(n Node) VectorPath -> Get(n)?.Path ?? VectorPath.Empty
    internal func Fit(n Node) ContentFit -> n.RareStyle?.Clip?.Fit ?? ContentFit.Fill
    internal func FillRule(n Node) FillRule -> n.RareStyle?.Clip?.FillRule ?? FillRule.NonZero

    internal func SetFillRule(n Node, fr FillRule) {
      if let v = n.RareStyle?.Clip {
        v.FillRule = fr
        prune(n, v)
      } else if fr != FillRule.NonZero { NodeRareStyle.Ensure(n).Clip = ClipPathValue{ FillRule: fr } }
    }

    internal func Visit(n Node, w bool, ref e StyleEntry) bool {
      let f = e.Field
      if !w {
        e = switch f {
          case StyleField.ClipPath: StyleEntry{ Field: f, Payload: Path(n).payload }
          case StyleField.ClipPathFit: StyleEntry{ Field: f, A: float32(int32(Fit(n))) }
          default: StyleEntry{ Field: f, A: float32(int32(FillRule(n))) }
        }
        return false
      }
      if f == StyleField.ClipPath {
        let p = entryPath(e)
        if samePath(Path(n), p) { return false }
        n.HasClipPath = p.CommandCount != 0
        if let v = n.RareStyle?.Clip {
          v.Path = p
          prune(n, v)
        } else if n.HasClipPath { NodeRareStyle.Ensure(n).Clip = ClipPathValue{ Path: p } }
      } else if f == StyleField.ClipPathFit {
        let fit = ContentFit(int32(e.A))
        if Fit(n) == fit { return false }
        if let v = n.RareStyle?.Clip {
          v.Fit = fit
          prune(n, v)
        } else if fit != ContentFit.Fill { NodeRareStyle.Ensure(n).Clip = ClipPathValue{ Fit: fit } }
      } else {
        let fr = Goo.FillRule(int32(e.A))
        if FillRule(n) == fr { return false }
        SetFillRule(n, fr)
      }
      return true
    }

    private func prune(n Node, v ClipPathValue) {
      if v.Path.CommandCount == 0 && v.Fit == ContentFit.Fill && v.FillRule == Goo.FillRule.NonZero {
        Remove(n)
      }
    }
  }
}

internal class ClipPathValue {
  internal var Path VectorPath = VectorPath.Empty
  internal var Fit ContentFit = ContentFit.Fill
  internal var FillRule FillRule
}
