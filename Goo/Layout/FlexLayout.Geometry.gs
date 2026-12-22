// Adapted from Sandbox.Layout (1e551e0), Flex/FlexAxis.cs.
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
//
// THE SOFTWARE IS PROVIDED "AlignSelf IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
package Goo

import System

internal data struct FlexAxis(Horizontal bool = false, Reversed bool = false) {
  internal func Offset(extent float32, start float32, size float32) float32 ->
    Reversed ? extent - start - size : start
  internal func Select(width float32, height float32) float32 -> Horizontal ? width : height
  internal func AutoStart(mask int32) bool ->
    (mask & (Horizontal ? (Reversed ? 4 : 1) : (Reversed ? 8 : 2))) != 0
  internal func AutoEnd(mask int32) bool ->
    (mask & (Horizontal ? (Reversed ? 1 : 4) : (Reversed ? 2 : 8))) != 0
}

internal struct FlexBox {
  internal var Width float32
  internal var Height float32
  internal var MinWidth float32
  internal var MinHeight float32
  internal var MaxWidth float32
  internal var MaxHeight float32
  internal var Ratio float32
  internal var Margin FlexInsets
  internal var Padding FlexInsets
  internal var Border FlexInsets
  internal var AutoMargins int32

  internal func Size(h bool) float32 -> h ? Width : Height
  internal func Min(h bool) float32 -> h ? MinWidth : MinHeight
  internal func Max(h bool) float32 -> h ? MaxWidth : MaxHeight
  internal func Decorations(h bool) float32 -> h
    ? Padding.Left + Padding.Right + Border.Left + Border.Right
    : Padding.Top + Padding.Bottom + Border.Top + Border.Bottom
  internal func Clamp(v float32, h bool) float32 ->
    MathF.Max(Decorations(h), MathF.Max(Min(h), MathF.Min(v, Max(h))))
}

internal partial class FlexLayoutEngine {
  internal func MainAxis(n Node, dir Direction) FlexAxis {
    let h = n.FlexDirection == FlexDirection.Row || n.FlexDirection == FlexDirection.RowReverse
    let rev = n.FlexDirection == FlexDirection.RowReverse || n.FlexDirection == FlexDirection.ColumnReverse
    return FlexAxis(h, rev != (h && dir == Direction.RightToLeft))
  }

  internal func CrossAxis(n Node, main FlexAxis, dir Direction) FlexAxis ->
    FlexAxis(!main.Horizontal,
      (n.FlexWrap == FlexWrap.WrapReverse) != (!main.Horizontal && dir == Direction.RightToLeft))

  private func Alignment(parent Node, child Node, axis FlexAxis) AlignSelf {
    let a = child.AlignSelf == AlignSelf.Auto ? AlignSelf(int32(parent.AlignItems) + 1) : child.AlignSelf
    return !axis.Horizontal && a == AlignSelf.Baseline ? AlignSelf.Start : a
  }

  private func EffectiveDirection(n Node, inherited Direction) Direction -> n.Direction != Direction.Auto
    ? n.Direction : (inherited == Direction.Auto ? Direction.LeftToRight : inherited)

  private func Known(v float32) bool -> Single.IsFinite(v)
  private func Zero(v float32) float32 -> Known(v) ? v : 0.0F
  private func Inner(v float32, dec float32) float32 -> Known(v) ? MathF.Max(0.0F, v - dec) : Single.NaN

  internal func LengthValue(len NodeLength, basis float32) float32 -> len.Unit == LengthUnit.Px ? len.Value
    : len.Unit == LengthUnit.Percent && Known(basis) ? len.Value * basis * 0.01F : Single.NaN

  private func padVal(len NodeLength, basis float32) float32 -> MathF.Max(0.0F, Zero(LengthValue(len, basis)))

  private func BorderValue(len NodeLength, density float32) float32 {
    if len.Unit != LengthUnit.Px || len.Value <= 0.0F { return 0.0F }
    return density > 0.0F
      ? float32(Math.Max(1.0, Math.Round(float64(len.Value) * density, MidpointRounding.AwayFromZero)) / density)
      : len.Value
  }

  private func ignoresAxis(ov FlexOverride, h bool) bool ->
    ov == FlexOverride.AssignedBox || ov == FlexOverride.BothIntrinsic || ov == (h ? FlexOverride.WidthIntrinsic : FlexOverride.HeightIntrinsic)

  private func setRawPos(n Node, x float32, y float32) {
    if n.LogicalLayout.Raw.X != x || n.LogicalLayout.Raw.Y != y {
      n.LogicalLayout.Raw.X = x
      n.LogicalLayout.Raw.Y = y
      n.LogicalLayout.RawMoved = true
    }
  }

  internal func ResolveMargins(n Node, in req FlexRequest) FlexInsets {
    let ow = req.OwnerWidth
    return FlexInsets(Zero(LengthValue(n.MarginLeft, ow)), Zero(LengthValue(n.MarginTop, ow)),
      Zero(LengthValue(n.MarginRight, ow)), Zero(LengthValue(n.MarginBottom, ow)))
  }

  private func ResolveIntrinsicAxisLength(
    n Node, len NodeLength, field StyleField, entries LengthNode?, h bool,
    in req FlexRequest, frame uint64, state FlexThreadState) float32 {
    let ireq = FlexRequest{
      OwnerWidth: req.OwnerWidth, OwnerHeight: req.OwnerHeight,
      Direction: EffectiveDirection(n, req.Direction), Density: req.Density
    }
    let ov = h ? (req.Override == FlexOverride.HeightIntrinsic ? FlexOverride.BothIntrinsic : FlexOverride.WidthIntrinsic)
      : (req.Override == FlexOverride.WidthIntrinsic ? FlexOverride.BothIntrinsic : FlexOverride.HeightIntrinsic)
    let minV = len.Unit == LengthUnit.MaxContent ? 0.0F : MeasureIntrinsicWithState(n, h, true, ireq, ov, frame, state)
    if len.Unit == LengthUnit.MinContent { return minV }
    let maxV = MeasureIntrinsicWithState(n, h, false, ireq, ov, frame, state)
    if len.Unit == LengthUnit.MaxContent { return maxV }
    var px = len.Value
    if let ls = entries {
      for i in 0 ... ls.Values.Count {
        if ls.Values[i].Field == field && Known(ls.Values[i].Pixels) { px = ls.Values[i].Pixels }
      }
    }
    return MathF.Min(maxV, MathF.Max(minV, px))
  }

  private func resolveAxisLimits(
    ignore bool, minLen NodeLength, maxLen NodeLength, basis float32,
    capped bool, c FlexConstraint, out minV float32, out maxV float32) {
    maxV = ignore ? Single.NaN : LengthValue(maxLen, basis)
    minV = ignore ? 0.0F : Zero(LengthValue(minLen, basis))
    if capped && c.Mode == FlexMeasureMode.AtMost {
      maxV = Known(maxV) ? MathF.Min(maxV, c.Size) : c.Size
      minV = MathF.Min(minV, maxV)
    }
    if !Known(maxV) { maxV = Single.PositiveInfinity }
  }

  internal func ResolveBox(n Node, in req FlexRequest) FlexBox {
    let (ow, oh) = (req.OwnerWidth, req.OwnerHeight)
    let (w, h) = (LengthValue(n.Width, ow), LengthValue(n.Height, oh))
    let bl = BorderValue(n.BorderLeftWidth, req.Density)
    let shape = n.Kind == NodeKind.Shape
    var ratio = n.AspectRatio
    if ratio <= 0.0F && shape && !req.Root && (!Known(w) || !Known(h)) {
      ratio = float32(n.ShapePath.ViewBoxWidth / n.ShapePath.ViewBoxHeight)
    }
    if ratio <= 0.0F && (n.Kind == NodeKind.Image || n.HasVectorState) && n.ImageIntrinsicHeight > 0.0F {
      ratio = n.ImageIntrinsicWidth / n.ImageIntrinsicHeight
    }
    let (igW, igH, cap) = (ignoresAxis(req.Override, true), ignoresAxis(req.Override, false),
      req.Override == FlexOverride.Capped)
    resolveAxisLimits(igW, n.MinWidth, n.MaxWidth, ow, cap, req.Width, out var minW, out var maxW)
    resolveAxisLimits(igH, n.MinHeight, n.MaxHeight, oh, cap, req.Height, out var minH, out var maxH)
    return FlexBox{
      Width: igW ? Single.NaN : w, Height: igH ? Single.NaN : h,
      MinWidth: minW, MinHeight: minH, MaxWidth: maxW, MaxHeight: maxH,
      Ratio: Known(ratio) ? ratio : 0.0F, Margin: ResolveMargins(n, in req),
      Padding: FlexInsets(padVal(n.PaddingLeft, ow), padVal(n.PaddingTop, ow),
        padVal(n.PaddingRight, ow), padVal(n.PaddingBottom, ow)),
      Border: FlexInsets(bl, shape ? bl : BorderValue(n.BorderTopWidth, req.Density),
        shape ? bl : BorderValue(n.BorderRightWidth, req.Density),
        shape ? bl : BorderValue(n.BorderBottomWidth, req.Density)),
      AutoMargins: (n.MarginLeft.Unit == LengthUnit.Auto ? 1 : 0) | (n.MarginTop.Unit == LengthUnit.Auto ? 2 : 0)
        | (n.MarginRight.Unit == LengthUnit.Auto ? 4 : 0) | (n.MarginBottom.Unit == LengthUnit.Auto ? 8 : 0)
    }
  }

  internal func Gap(n Node, horiz bool, basis float32) float32 {
    let len = horiz ? n.ColumnGap : n.RowGap
    let v = LengthValue(len, basis)
    return MathF.Max(0.0F, Zero(len.Unit == LengthUnit.Unset && !Known(v) ? LengthValue(n.Gap, basis) : v))
  }

  internal func RelativeOffset(n Node, horiz bool, owner float32, dir Direction) float32 {
    if n.Position == PositionType.Static { return 0.0F }
    let (sl, el) = horiz ? (n.Left, n.Right) : (n.Top, n.Bottom)
    if sl.Unit == LengthUnit.Unset && el.Unit == LengthUnit.Unset { return 0.0F }
    let (s, e) = (LengthValue(sl, owner), LengthValue(el, owner))
    return Known(s) && !(horiz && dir == Direction.RightToLeft && Known(e)) ? s : -Zero(e)
  }

  internal func Distribute(kind JustifyContent, free float32, count int32, out spacing float32) float32 {
    spacing = 0.0F
    if kind == JustifyContent.Center { return free * 0.5F }
    if kind == JustifyContent.End { return free }
    if free <= 0.0F { return 0.0F }
    if kind == JustifyContent.SpaceBetween && count > 1 { spacing = free / (count - 1) }
    else if kind == JustifyContent.SpaceAround && count > 0 {
      spacing = free / count
      return spacing * 0.5F
    } else if kind == JustifyContent.SpaceEvenly {
      spacing = free / (count + 1)
      return spacing
    }
    return 0.0F
  }

  shared {
    internal func PixelRound(value float64, density float32, ceil bool = false, floor bool = false) float64 {
      if density == 0.0F { return value }
      let scaled = value * density
      let whole = Math.Floor(scaled)
      let frac = scaled - whole
      if frac < 0.0001 { return whole / density }
      return (whole + (frac > 0.9999 || ceil || (!floor && frac >= 0.4999) ? 1.0 : 0.0)) / density
    }
  }

  private func SnappedLength(
    start float64, len float32, snapStart float64, density float32, measured bool
  ) float32 {
    let w = measured ? PixelRound(len, density, ceil: true) : PixelRound(start + len, density) - snapStart
    return float32(w == 0.0 && len > 0.0F ? 1.0 / density : w)
  }

  private func markFinalized(n Node, hasAbs bool) {
    n.LogicalLayout.HasAbsoluteDescendant = hasAbs
    n.LogicalLayout.Finalized = true
    n.LogicalLayout.RawMoved = false
  }

  private func FinalizeGeometry(
    n Node, x float64, y float64, snapX float64, snapY float64, density float32, frame uint64,
    in inherited AbsoluteBlock, state FlexThreadState, root bool = false, parentUnchanged bool = false
  ) {
    if !n.LogicalLayout.Valid { return }
    let ll = n.LogicalLayout
    let raw = ll.Raw
    let ax = x + raw.X
    let ay = y + raw.Y
    let meas = !n.HasCustomLayout && IsMeasured(n)
    let left = PixelRound(ax, density, floor: meas)
    let top = PixelRound(ay, density, floor: meas)
    let snapped = density == 0.0F ? raw : Rect{
      X: float32(left - snapX), Y: float32(top - snapY),
      W: SnappedLength(ax, raw.W, left, density, meas),
      H: SnappedLength(ay, raw.H, top, density, meas)
    }
    let old = ll.Snapped
    let same = snapped.X == old.X && snapped.Y == old.Y && snapped.W == old.W && snapped.H == old.H
    let unchanged = parentUnchanged && !ll.RawMoved && ll.Density == density
    if unchanged && ll.Finalized && ll.Generation != frame && n.FlexMeasures.HasCommitted && same
      && !(ll.HasAbsoluteDescendant && !root && n.Position == PositionType.Static) { return }
    n.LogicalLayout.Snapped = snapped
    if !same { n.LogicalLayout.RectSynced = false }
    let leaf = IsMeasured(n)
    if leaf || n.Children.Count == 0 || n.SolverMode == LayoutSolverMode.Sized {
      if leaf && (n.HasCustomLayout || n.Children.Count > 0) { FinalizeMeasuredChildren(n, density, frame, state) }
      markFinalized(n, false)
      return
    }
    let bdr = ll.Border
    let block = root || n.Position != PositionType.Static
      ? AbsoluteBlock(ax + bdr.Left, ay + bdr.Top, Inner(raw.W, bdr.Sum(true)),
        Inner(raw.H, bdr.Sum(false)), ll.Direction) : inherited
    let vs = n.SolverMode == LayoutSolverMode.Virtual ? n.RetainedVirtualState : nil
    let pCount = vs?.PlacementCount ?? 0
    let cW = Inner(raw.W, bdr.Sum(true) + ll.Padding.Sum(true))
    let cH = Inner(raw.H, bdr.Sum(false) + ll.Padding.Sum(false))
    var hasAbs = false
    for i in 0 ... n.Children.Count {
      let child = n.Children[i]
      if child.IsPortal { continue }
      if child.Display == Display.None {
        Hide(child, frame)
        continue
      }
      if let vstate = vs && i < pCount {
        let p = vstate.PlacementAt(i)
        var key = FlexRequest{
          Width: p.HasW ? FlexConstraint.Exact(p.W) : FlexConstraint{}, Height: p.HasH ? FlexConstraint.Exact(p.H) : FlexConstraint{},
          OwnerWidth: cW, OwnerHeight: cH, Direction: ll.Direction, Density: density
        }
        Solve(child, ref key, true, frame, state)
        setRawPos(child, bdr.Left + ll.Padding.Left + p.X, bdr.Top + ll.Padding.Top + p.Y)
      } else if child.Position == PositionType.Absolute {
        PlaceAbsolute(n, child, ax, ay, in block, density, frame, state)
        hasAbs = true
      }
      FinalizeGeometry(child, ax, ay, left, top, density, frame, in block, state, false, unchanged)
      if child.Position == PositionType.Static && child.LogicalLayout.HasAbsoluteDescendant { hasAbs = true }
    }
    if density != 0.0F && !n.HasCustomLayout && n.Kind != NodeKind.Editor && vs == nil
      && n.OverflowX != Overflow.Scroll && n.OverflowY != Overflow.Scroll {
      let eh = (ll.ContentAxes & 1) != 0 && n.OverflowX == Overflow.Hidden
      let ev = (ll.ContentAxes & 2) != 0 && n.OverflowY == Overflow.Hidden
      if eh || ev { ExpandContentClip(n, left, top, snapX, snapY, density, eh, ev) }
    }
    markFinalized(n, hasAbs)
  }

  private func snapClip(
    pos float64, lo float64, hi float64, cur float32, d float32, out delta float64) float32 {
    delta = lo < 0.0 ? PixelRound(pos + lo, d, floor: true) - pos : 0.0
    return float32((hi > cur ? PixelRound(pos + hi, d, ceil: true) - pos : float64(cur)) - delta)
  }

  private func ExpandContentClip(
    n Node, x float64, y float64, px float64, py float64, density float32, horiz bool, vert bool) {
    let (s, b, raw) = (n.LogicalLayout.Snapped, n.LogicalLayout.Border, n.LogicalLayout.Raw)
    var (l, t, r, bt) = (float64(b.Left), float64(b.Top),
      float64(s.W) - float64(b.Right), float64(s.H) - float64(b.Bottom))
    let clip = FlexInsets(b.Left - 0.0001F, b.Top - 0.0001F, raw.W - b.Right + 0.0001F, raw.H - b.Bottom + 0.0001F)
    CollectContentBounds(n, 0.0, 0.0, 0.0, 0.0, in clip, horiz, vert, ref l, ref t, ref r, ref bt)
    l -= b.Left
    t -= b.Top
    r += b.Right
    bt += b.Bottom
    if l >= 0.0 && t >= 0.0 && r <= s.W && bt <= s.H { return }
    let nw = snapClip(x, l, r, s.W, density, out var dx)
    let nh = snapClip(y, t, bt, s.H, density, out var dy)
    let (sx, sy) = (x + dx, y + dy)
    n.LogicalLayout.Snapped = Rect{
      X: dx == 0.0 ? s.X : float32(sx - px), Y: dy == 0.0 ? s.Y : float32(sy - py), W: nw, H: nh
    }
    n.LogicalLayout.RectSynced = false
    if dx == 0.0 && dy == 0.0 { return }
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.IsPortal || !c.LogicalLayout.Valid { continue }
      if dx != 0.0 { c.LogicalLayout.Snapped.X = (float32(x) + c.LogicalLayout.Snapped.X) - float32(sx) }
      if dy != 0.0 { c.LogicalLayout.Snapped.Y = (float32(y) + c.LogicalLayout.Snapped.Y) - float32(sy) }
      c.LogicalLayout.RectSynced = false
    }
  }

  private func extendAxis(
    rPos float64, rLen float32, sPos float64, sLen float32, lo float32, hi float32,
    ref minV float64, ref maxV float64) {
    if rPos >= lo && rPos <= hi { minV = Math.Min(minV, sPos) }
    let e = rPos + rLen
    if e >= lo && e <= hi { maxV = Math.Max(maxV, sPos + sLen) }
  }

  private func CollectContentBounds(
    n Node, x float64, y float64, rx float64, ry float64, in clip FlexInsets,
    horiz bool, vert bool, ref l float64, ref t float64, ref r float64, ref bt float64) {
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.IsPortal || !c.LogicalLayout.Valid || c.Position == PositionType.Absolute { continue }
      let (box, raw) = (c.LogicalLayout.Snapped, c.LogicalLayout.Raw)
      let (cx, cy) = (x + box.X, y + box.Y)
      if horiz { extendAxis(rx + raw.X, raw.W, cx, box.W, clip.Left, clip.Right, ref l, ref r) }
      if vert { extendAxis(ry + raw.Y, raw.H, cy, box.H, clip.Top, clip.Bottom, ref t, ref bt) }
      let (vx, vy) = (horiz && c.OverflowX == Overflow.Visible, vert && c.OverflowY == Overflow.Visible)
      if (vx || vy) && c.Children.Count != 0 && !IsMeasured(c) && !c.HasCustomLayout {
        CollectContentBounds(c, cx, cy, rx + raw.X, ry + raw.Y, in clip, vx, vy, ref l, ref t, ref r, ref bt)
      }
    }
  }

  private func FinalizeMeasuredChildren(n Node, density float32, frame uint64, state FlexThreadState) {
    if n.SolverMode == LayoutSolverMode.Custom {
      n.RetainedCustomLayout!!.Arrange(state, frame)
      return
    }
    let isImg = n.Kind == NodeKind.Image
    let isVec = !isImg && n.HasVectorState
    let isEd = !isImg && !isVec && n.Kind == NodeKind.Editor
    if !isImg && !isVec && !isEd { return }
    let ll = n.LogicalLayout
    let dir = ll.Direction
    let edW = isEd ? TextEditorLayouts.For(n,
      MathF.Max(0.0F, ll.Snapped.W - ll.Border.Sum(true) - ll.Padding.Sum(true)),
      MathF.Max(0.0F, ll.Snapped.H - ll.Border.Sum(false) - ll.Padding.Sum(false))).ParagraphWidth : 0.0F
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.IsPortal { continue }
      var req = if isImg { Normalize(RootRequest(ll.Snapped.W, ll.Snapped.H, density, dir)) }
        else if isVec {
          Normalize(FlexRequest{
            OwnerWidth: n.ImageIntrinsicWidth, OwnerHeight: n.ImageIntrinsicHeight,
            Density: density, Direction: dir, Root: true
          })
        } else {
          var r = Normalize(RootRequest(c.EditorSlotBlock ? edW : Single.NaN, Single.NaN, density, dir))
          r.Baseline = true
          r
        }
      ArrangeSubtreeWithState(c, ref req, frame, state)
    }
  }

  private func resolveIntrinsicAxis(
    n Node, h bool, entries LengthNode?, in req FlexRequest, frame uint64, state FlexThreadState,
    ref size float32, ref minV float32, ref maxV float32) {
    if ignoresAxis(req.Override, h) { return }
    let (sl, xl, nl, c) = h
      ? (n.Width, n.MaxWidth, n.MinWidth, req.Width) : (n.Height, n.MaxHeight, n.MinHeight, req.Height)
    let cap = req.Override == FlexOverride.Capped && c.Mode == FlexMeasureMode.AtMost
    if sl.Unit >= LengthUnit.MinContent {
      size = ResolveIntrinsicAxisLength(n, sl, h ? StyleField.Width : StyleField.Height, entries, h, in req, frame, state)
    }
    if xl.Unit >= LengthUnit.MinContent {
      var m = ResolveIntrinsicAxisLength(n, xl, h ? StyleField.MaxWidth : StyleField.MaxHeight, entries, h, in req, frame, state)
      if cap { m = Known(m) ? MathF.Min(m, c.Size) : c.Size }
      maxV = Known(m) ? m : Single.PositiveInfinity
    }
    if nl.Unit >= LengthUnit.MinContent {
      var m = Zero(ResolveIntrinsicAxisLength(
        n, nl, h ? StyleField.MinWidth : StyleField.MinHeight, entries, h, in req, frame, state))
      if cap { m = MathF.Min(m, maxV) }
      minV = m
    }
  }

  private func ResolveIntrinsicBox(
    ref box FlexBox, n Node, in req FlexRequest, frame uint64, state FlexThreadState) {
    if n.Width.Unit < LengthUnit.MinContent && n.Height.Unit < LengthUnit.MinContent
      && n.MinWidth.Unit < LengthUnit.MinContent && n.MinHeight.Unit < LengthUnit.MinContent
      && n.MaxWidth.Unit < LengthUnit.MinContent && n.MaxHeight.Unit < LengthUnit.MinContent { return }
    let entries = LengthDeclarations.Get(n)
    resolveIntrinsicAxis(n, true, entries, in req, frame, state, ref box.Width, ref box.MinWidth, ref box.MaxWidth)
    resolveIntrinsicAxis(
      n, false, entries, in req, frame, state, ref box.Height, ref box.MinHeight, ref box.MaxHeight)
    if n.Kind == NodeKind.Shape && n.AspectRatio <= 0.0F && !req.Root
      && Known(box.Width) && Known(box.Height) { box.Ratio = 0.0F }
  }
}
