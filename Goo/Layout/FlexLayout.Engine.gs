// Adapted from Sandbox.Layout (1e551e0), Layout/MeasurementCache.cs and Layout/Baseline.cs.
// Copyright (c) 2025 Facepunch Studios Ltd
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
package Goo

import System
import System.Runtime.CompilerServices
import System.Threading

internal partial class FlexLayoutEngine {
  shared {
    internal let Shared FlexLayoutEngine = FlexLayoutEngine()
    private var frames int64 = 1L
    private var nextEngineId int32
    private let entryMetrics TextMetrics = TextMetrics()

    internal func Invalidate(node Node) {
      let epoch = uint64(Volatile.Read(in frames))
      var cur Node? = node
      while let item = cur {
        let parent = item.Parent
        if !item.FlexMeasures.HasCommitted && !item.FlexMeasures.HasMeasures
          && item.FlexMeasures.MeasureEpoch == epoch && !item.LogicalLayout.RectSynced
          && !item.HasCustomLayout && (parent == nil || parent.EditorState == nil) { break }
        item.FlexMeasures.Clear()
        item.FlexMeasures.MeasureEpoch = epoch
        item.LogicalLayout.RectSynced = false
        CustomLayouts.State(item)?.ChildInvalidated()
        if item.IsPortal { break }
        if let ed = parent?.EditorState {
          ed.ClearParagraphs()
          ed.Dirty = true
          ed.Layout = nil
        }
        cur = parent
      }
    }

    private func IsMeasured(n Node) bool -> n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry
      || n.Kind == NodeKind.Editor || n.Kind == NodeKind.Image || n.HasVectorState || n.SolverMode == LayoutSolverMode.Custom
  }

  internal let EngineId uint32 = uint32(Interlocked.Increment(ref nextEngineId))
  internal var MeasureContent((Node, FlexConstraint, FlexConstraint) -> FlexSize)?

  internal func MeasureCount(node Node) int32 -> FlexThreadState.Current().Measures.Count(node, EngineId)

  internal func RootRequest(w float32, h float32, density float32, dir Direction) FlexRequest -> FlexRequest{
    Width: FlexConstraint.Cap(w), Height: FlexConstraint.Cap(h),
    OwnerWidth: w, OwnerHeight: h, Density: density, Direction: dir, Root: true, Override: FlexOverride.Viewport
  }

  private func runRoot(n Node, req FlexRequest, arrange bool, x float32, y float32) FlexSize {
    var key = Normalize(req)
    let ts = FlexThreadState.Current()
    let top = ts.Arena.Top
    if top == 0 { ts.Measures.BeginPass() }
    let f = uint64(Interlocked.Increment(ref frames))
    try {
      return arrange ? ArrangeSubtreeWithState(n, ref key, f, ts, x, y) : Solve(n, ref key, false, f, ts)
    } finally { ts.Arena.Release(top) }
  }

  internal func MeasureSubtree(node Node, request FlexRequest) FlexSize ->
    runRoot(node, request, false, 0.0F, 0.0F)

  internal func MeasureIntrinsicWithState(
    node Node, horiz bool, minimum bool, request FlexRequest, ov FlexOverride, frame uint64, state FlexThreadState
  ) float32 {
    var key = Normalize(request)
    SetAxis(ref key, horiz, minimum ? FlexConstraint.Minimum() : FlexConstraint{})
    key.Override = ov
    key.Baseline = false
    let res = Solve(node, ref key, false, frame, state)
    return horiz ? res.Width : res.Height
  }

  internal func ArrangeSubtree(node Node, request FlexRequest, x float32 = 0.0F, y float32 = 0.0F) FlexSize ->
    runRoot(node, request, true, x, y)

  internal func ArrangeSubtreeWithState(
    node Node, ref request FlexRequest, frame uint64, state FlexThreadState, x float32 = 0.0F, y float32 = 0.0F
  ) FlexSize {
    let res = Solve(node, ref request, true, frame, state)
    if node.LogicalLayout.Valid {
      let m = node.LogicalLayout.Margin
      setRawPos(node,
        x + m.Left + RelativeOffset(node, true, request.OwnerWidth, request.Direction),
        y + m.Top + RelativeOffset(node, false, request.OwnerHeight, request.Direction))
      FinalizeGeometry(node, 0.0, 0.0, 0.0, 0.0, request.Density, frame, AbsoluteBlock{}, state, true, true)
    }
    return res
  }

  /// Lets the own Width and Height of a child win over the size that a custom layout gives it.
  /// An AspectRatio gives one axis from the other.
  internal func KeepOwnSize(n Node, ref req FlexRequest) {
    let (ownW, ownH, ratio) = (Overlay.IsSet(n.Width), Overlay.IsSet(n.Height), n.AspectRatio > 0.0F)
    let autoW = n.MarginLeft.Unit == LengthUnit.Auto || n.MarginRight.Unit == LengthUnit.Auto
    let autoH = n.MarginTop.Unit == LengthUnit.Auto || n.MarginBottom.Unit == LengthUnit.Auto
    if !ownW && !ownH && !ratio && !autoW && !autoH { return }
    let freeH = ratio && !ownH && (ownW || (req.Width.Mode == FlexMeasureMode.Exactly && !autoW))
    let freeW = ratio && !ownW && !freeH && (ownH || (req.Height.Mode == FlexMeasureMode.Exactly && !autoH))
    req.Width = relax(req.Width, ownW || autoW, freeW)
    req.Height = relax(req.Height, ownH || autoH, freeH)
  }

  private func relax(c FlexConstraint, own bool, free bool) FlexConstraint ->
    c.Mode == FlexMeasureMode.MinContent ? c : free ? FlexConstraint{}
      : own && c.Mode == FlexMeasureMode.Exactly ? FlexConstraint.Cap(c.Size) : c

  /// Places a child of a custom layout in its slot in the content area of the parent. A child at its measured size keeps that size.
  /// Without commit, only returns its text baseline in the content area, or NaN without text.
  internal func SolveCustomChild(
    parent Node, in c CustomLayoutChild, dir Direction, commit bool, frame uint64, state FlexThreadState) float32 {
    let child = c.Node
    let measured = c.HasMeasured && c.Measured.Width == c.Bounds.Width && c.Measured.Height == c.Bounds.Height
    var req = FlexRequest{
      OwnerWidth: float32(c.HasMeasured ? c.Basis.Width : c.Bounds.Width),
      OwnerHeight: float32(c.HasMeasured ? c.Basis.Height : c.Bounds.Height),
      Direction: dir, Density: CustomLayouts.Density,
      Override: measured ? FlexOverride.AssignedBox : FlexOverride.None, Baseline: !commit
    }
    let m = ResolveMargins(child, in req)
    let width = MathF.Max(0.0F, float32(c.Bounds.Width) - m.Sum(true))
    let height = float32(c.Bounds.Height) - m.Sum(false)
    req.Width = FlexConstraint.Exact(width)
    req.Height = FlexConstraint.Exact(height)
    if !measured { KeepOwnSize(child, ref req) }
    let res = Solve(child, ref req, commit, frame, state)
    let top = autoMargin(child.MarginTop, child.MarginBottom, height - res.Height, false)
    if !commit { return res.TextBaseline ? float32(c.Bounds.Y) + m.Top + top + res.Baseline : Single.NaN }
    let left = autoMargin(child.MarginLeft, child.MarginRight, width - res.Width, dir == Direction.RightToLeft)
    let ll = parent.LogicalLayout
    setRawPos(child,
      ll.Border.Left + ll.Padding.Left + float32(c.Bounds.X) + left + m.Left + RelativeOffset(child, true, req.OwnerWidth, dir),
      ll.Border.Top + ll.Padding.Top + float32(c.Bounds.Y) + top + m.Top + RelativeOffset(child, false, req.OwnerHeight, dir))
    return Single.NaN
  }

  /// Returns the space before a child. Without automatic margins, the child is at the start or at the end.
  @MethodImpl(MethodImplOptions.AggressiveInlining)
  private func autoMargin(before NodeLength, after NodeLength, free float32, end bool) float32 {
    if free <= 0.0F || (before.Unit != LengthUnit.Auto && after.Unit != LengthUnit.Auto) { return end ? free : 0.0F }
    return before.Unit != LengthUnit.Auto ? 0.0F : after.Unit == LengthUnit.Auto ? free * 0.5F : free
  }

  private func Normalize(request FlexRequest) FlexRequest {
    var key = request
    key.OwnerWidth = Known(key.OwnerWidth) ? Zero(key.OwnerWidth) + 0.0F : Single.NaN
    key.OwnerHeight = Known(key.OwnerHeight) ? Zero(key.OwnerHeight) + 0.0F : Single.NaN
    return key
  }

  private func Hide(node Node, frame uint64) {
    let ll = node.LogicalLayout
    if !ll.Valid && ll.Generation != 0uL && !node.FlexMeasures.HasMeasures { return }
    node.LogicalLayout = LayoutResult{Generation: frame}
    node.FlexMeasures.Clear()
    if IsMeasured(node) { return }
    for i in 0 ... node.Children.Count {
      if !node.Children[i].IsPortal { Hide(node.Children[i], frame) }
    }
  }

  private func ChildRequest(in p FlexRequest, w float32, h float32, dir Direction) FlexRequest ->
    FlexRequest{OwnerWidth: w, OwnerHeight: h, Density: p.Density, Direction: dir}

  private func Transfer(box FlexBox, v float32, horiz bool, replaced bool) float32 {
    if !replaced { return horiz ? v * box.Ratio : v / box.Ratio }
    let c = MathF.Max(0.0F, v - box.Decorations(!horiz))
    return box.Decorations(horiz) + (horiz ? c * box.Ratio : c / box.Ratio)
  }

  private func Preferred(box FlexBox, c FlexConstraint, horiz bool, viewport bool) float32 {
    if c.Mode == FlexMeasureMode.Exactly { return box.Clamp(c.Size, horiz) }
    if Known(box.Size(horiz)) { return box.Clamp(box.Size(horiz), horiz) }
    if box.Min(horiz) == box.Max(horiz) { return box.Clamp(box.Min(horiz), horiz) }
    return viewport && c.Mode == FlexMeasureMode.AtMost && !Known(box.Max(horiz))
      ? box.Clamp(c.Size - box.Margin.Sum(horiz), horiz) : Single.NaN
  }

  private func Used(v float32, c FlexConstraint, box FlexBox, horiz bool) float32 ->
    box.Clamp(c.Mode == FlexMeasureMode.AtMost ? MathF.Min(v, c.Size) : v, horiz)

  private func ContentConstraint(c FlexConstraint, def float32, maxV float32, dec float32) FlexConstraint ->
    Known(def) ? FlexConstraint.Exact(def - dec) : c.Mode == FlexMeasureMode.MinContent ? FlexConstraint.Minimum()
      : FlexConstraint.Cap((c.Mode == FlexMeasureMode.AtMost ? MathF.Min(c.Size, maxV) : maxV) - dec)

  private func dep(l NodeLength) bool -> l.Unit == LengthUnit.Percent || l.Unit >= LengthUnit.Em

  private func OwnerIndependent(n Node) bool {
    if n.FlexMeasures.OwnerIndependent != 0 { return n.FlexMeasures.OwnerIndependent == 1 }
    let ind = n.Kind != NodeKind.Editor && !n.HasCustomLayout
      && !dep(n.Width) && !dep(n.Height) && !dep(n.MinWidth) && !dep(n.MinHeight)
      && !dep(n.MaxWidth) && !dep(n.MaxHeight) && !dep(n.MarginLeft) && !dep(n.MarginTop)
      && !dep(n.MarginRight) && !dep(n.MarginBottom) && !dep(n.PaddingLeft) && !dep(n.PaddingTop)
      && !dep(n.PaddingRight) && !dep(n.PaddingBottom)
    n.FlexMeasures.OwnerIndependent = ind ? uint8(1) : uint8(2)
    return ind
  }

  internal func Solve(
    node Node, ref request FlexRequest, arrange bool, frame uint64, state FlexThreadState, contentMain int32 = 0
  ) FlexSize {
    if node.Display == Display.None {
      if arrange { Hide(node, frame) }
      return FlexSize{}
    }
    let key = request.CacheKey(OwnerIndependent(node), contentMain)
    if node.FlexMeasures.HasCommitted && node.FlexMeasures.Committed.Matches(in key) {
      let ll = node.LogicalLayout
      return FlexSize{
        Width: ll.Raw.W, Height: ll.Raw.H, Baseline: ll.Baseline,
        TextBaseline: ll.TextBaseline, ContentAxes: ll.ContentAxes
      }
    }
    if !arrange && node.FlexMeasures.HasMeasures
      && state.Measures.TryMeasure(node, EngineId, in key, out var cached) { return cached }
    var box = ResolveBox(node, in request)
    if node.HasRelativeLengths { ResolveIntrinsicBox(ref box, node, in request, frame, state) }
    let dir = EffectiveDirection(node, request.Direction)
    let ov = request.Override
    let vp = ov == FlexOverride.Viewport
    var w = Preferred(box, request.Width, true, vp)
    var h = Preferred(box, request.Height, false, vp)
    if box.Ratio > 0.0F {
      let rep = node.Kind == NodeKind.Image || node.HasVectorState
      if !Known(w) && Known(h) && ov != FlexOverride.WidthIntrinsic && ov != FlexOverride.BothIntrinsic {
        w = Used(Transfer(box, h, true, rep), request.Width, box, true)
      } else if !Known(h) && Known(w) && ov != FlexOverride.HeightIntrinsic && ov != FlexOverride.BothIntrinsic {
        h = Used(Transfer(box, w, false, rep), request.Height, box, false)
      }
    }
    let leaf = IsMeasured(node)
    let res = if leaf {
      if arrange && node.FlexMeasures.HasMeasures
        && state.Measures.TryMeasure(node, EngineId, in key, out var m) { m }
      else { MeasureLeaf(node, in request, box, w, h, frame, state) }
    } else if !arrange && !request.Baseline && Known(w) && Known(h) {
      FlexSize{Width: w, Height: h, Baseline: h}
    } else if node.Children.Count == 0 || node.SolverMode == LayoutSolverMode.Virtual
      || node.SolverMode == LayoutSolverMode.Sized {
      let rh = Known(h) ? h : box.Clamp(0.0F, false)
      FlexSize{Width: Known(w) ? w : box.Clamp(0.0F, true), Height: rh, Baseline: rh}
    } else { SolveFlex(node, ref request, box, dir, w, h, arrange, frame, state) }
    if arrange {
      var ll = node.LogicalLayout
      ll.Raw.W = res.Width
      ll.Raw.H = res.Height
      ll.Margin = box.Margin
      ll.Padding = box.Padding
      ll.Border = box.Border
      ll.Direction = dir
      ll.Density = request.Density
      ll.Baseline = res.Baseline
      ll.TextBaseline = res.TextBaseline
      ll.ContentAxes = uint8(res.ContentAxes | contentMain)
      ll.Valid = true
      ll.Finalized = false
      ll.RectSynced = false
      ll.Generation = frame
      node.LogicalLayout = ll
      node.FlexMeasures.Committed = key
      node.FlexMeasures.HasCommitted = true
    } else { state.Measures.Store(node, EngineId, in key, res) }
    return res
  }

  private func MeasureLeaf(
    n Node, in req FlexRequest, box FlexBox, w float32, h float32, frame uint64, state FlexThreadState
  ) FlexSize {
    let (hd, vd) = (box.Decorations(true), box.Decorations(false))
    var (rw, rh, contentAxes) = (w, h, uint8(0))
    if !Known(w) || !Known(h) {
      let wc = ContentConstraint(req.Width, w, box.MaxWidth, hd)
      let hc = ContentConstraint(req.Height, h, box.MaxHeight, vd)
      let m = if let cb = MeasureContent { cb(n, wc, hc) }
        else { DefaultMeasure(n, wc, hc, EffectiveDirection(n, req.Direction), frame, state) }
      if !Known(w) { rw = Used(MathF.Max(0.0F, Zero(m.Width)) + hd, req.Width, box, true) }
      if !Known(h) { rh = Used(MathF.Max(0.0F, Zero(m.Height)) + vd, req.Height, box, false) }
      if n.HasCustomLayout {
        if rw == float32(m.Width) + hd { contentAxes |= uint8(1) }
        if rh == float32(m.Height) + vd { contentAxes |= uint8(2) }
      }
    }
    let (cw, ch) = (MathF.Max(0.0F, rw - hd), MathF.Max(0.0F, rh - vd))
    let bl = !req.Baseline ? Single.NaN
      : n.HasCustomLayout ? n.RetainedCustomLayout!!.Baseline(cw, ch, EffectiveDirection(n, req.Direction), state, frame)
      : DefaultBaseline(n, cw, ch)
    let hasB = Known(bl)
    return FlexSize{
      Width: rw, Height: rh, TextBaseline: hasB, ContentAxes: contentAxes,
      Baseline: hasB ? box.Border.Top + box.Padding.Top + bl : rh
    }
  }

  private func textCap(c FlexConstraint) float32 -> c.Mode == FlexMeasureMode.Unbounded ? -1.0F : c.Size

  private func DefaultMeasure(
    n Node, w FlexConstraint, h FlexConstraint, dir Direction, frame uint64, state FlexThreadState) FlexSize {
    if n.SolverMode == LayoutSolverMode.Custom {
      let m = n.RetainedCustomLayout!!.Measure(w, h, state, frame, dir)
      return FlexSize{Width: float32(m.Width), Height: float32(m.Height)}
    }
    switch n.Kind {
      case NodeKind.Text {
        let t = TextLayouts.For(n, textCap(w), measuring: true)
        return FlexSize{Width: w.Mode == FlexMeasureMode.MinContent ? t.MinWidth : t.Width, Height: t.Height}
      }
      case NodeKind.Entry { return FlexSize{Height: TextLayouts.resolvedLineHeight(n)} }
      case NodeKind.Editor {
        let ed = TextEditorLayouts.For(n, textCap(w), h.Mode == FlexMeasureMode.Exactly ? h.Size : -1.0F, true)
        return FlexSize{Width: ed.Width, Height: ed.Height}
      }
      case _ when n.Kind == NodeKind.Image || n.HasVectorState {
        let (iw, ih) = (n.ImageIntrinsicWidth, n.ImageIntrinsicHeight)
        let s = iw > 0.0F && ih > 0.0F ? MathF.Min(1.0F, MathF.Min(
          w.Mode == FlexMeasureMode.AtMost ? w.Size / iw : 1.0F, h.Mode == FlexMeasureMode.AtMost ? h.Size / ih : 1.0F)) : 1.0F
        return FlexSize{Width: iw * s, Height: ih * s}
      }
      case _ { return FlexSize{} }
    }
  }

  private func lineBase(h float32, ascent float32, descent float32) float32 ->
    (h - (descent - ascent)) * 0.5F - ascent

  private func DefaultBaseline(n Node, w float32, h float32) float32 {
    if n.Kind == NodeKind.Text {
      let t = TextLayouts.For(n, w, measuring: true)
      if let rich = t.Rich && rich.Lines.Count > 0 {
        return lineBase(rich.Lines[0].Height, rich.Lines[0].Ascent, rich.Lines[0].Descent)
      }
      return t.Lines.Count == 0 ? Single.NaN : lineBase(TextLayouts.resolvedLineHeight(n), t.Ascent, t.Descent)
    }
    if n.Kind == NodeKind.Entry {
      let sh = entryMetrics.BufferShape(n)
      return lineBase(h, sh.Ascent, sh.Descent)
    }
    if n.Kind == NodeKind.Editor {
      let ed = TextEditorLayouts.For(n, w, h, true)
      if ed.Lines.Count > 0 {
        return ed.Lines[0].Top + lineBase(ed.Lines[0].Height, ed.Lines[0].Ascent, ed.Lines[0].Descent)
      }
    }
    return Single.NaN
  }
}
