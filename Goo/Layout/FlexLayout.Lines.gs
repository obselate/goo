// Adapted from Sandbox.Layout (1e551e0), Layout/Flex/FlexLayout.cs and Flex/FlexLine.cs.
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
// THE SOFTWARE IS PROVIDED "AlignSelf IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
package Goo

import System

internal partial class FlexLayoutEngine {
  shared {
    private const chromeAutomaticMinimum bool = false
    internal prop UsesChromiumAutomaticMinimum bool { get -> chromeAutomaticMinimum }
  }

  private func InFlow(n Node) bool ->
    !n.IsPortal && n.Display != Display.None && n.Position != PositionType.Absolute

  private func SetAxis(ref req FlexRequest, h bool, c FlexConstraint) {
    if h { req.Width = c } else { req.Height = c }
  }

  private func measureIntrinsicAxis(
    child Node, in req FlexRequest, h bool, mainC FlexConstraint, crossC FlexConstraint, frame uint64, state FlexThreadState) FlexSize {
    var r = req
    SetAxis(ref r, !h, crossC)
    SetAxis(ref r, h, mainC)
    r.Override = h ? FlexOverride.WidthIntrinsic : FlexOverride.HeightIntrinsic
    return Solve(child, ref r, false, frame, state)
  }

  private func PrepareItem(
    parent Node, child Node, childIdx int32, state FlexThreadState, slot int32, in req FlexRequest,
    axis FlexAxis, crossAxis FlexAxis, crossSize float32, crossLimit float32,
    intrinsic FlexMeasureMode, crossMode FlexMeasureMode, frame uint64) {
    var box = ResolveBox(child, in req)
    if child.HasRelativeLengths { ResolveIntrinsicBox(ref box, child, in req, frame, state) }
    let h = axis.Horizontal
    let (pref, cross) = (box.Size(h), box.Size(!h))
    let align = Alignment(parent, child, axis)
    let stretch = align == AlignSelf.Stretch && !Known(cross)
      && !crossAxis.AutoStart(box.AutoMargins) && !crossAxis.AutoEnd(box.AutoMargins)
    let crossReq = if stretch && parent.FlexWrap == FlexWrap.NoWrap && Known(crossSize) {
      FlexConstraint.Exact(crossSize - box.Margin.Sum(!h))
    } else if !Known(cross) && crossMode == FlexMeasureMode.MinContent { FlexConstraint.Minimum() }
    else if !h && !Known(cross) { FlexConstraint.Cap(crossLimit - box.Margin.Sum(true)) }
    else { FlexConstraint{} }
    let dec = box.Decorations(h)
    let rep = child.Kind == NodeKind.Image || child.HasVectorState
    let defCross = Known(cross) ? cross : (crossReq.Mode == FlexMeasureMode.Exactly ? crossReq.Size : Single.NaN)
    let transfer = box.Ratio > 0.0F && Known(defCross)
      ? Transfer(box, box.Clamp(defCross, !h), h, rep) : Single.NaN
    let maxV = box.Max(h)
    var basis = if child.HasRelativeLengths && child.FlexBasis.Unit >= LengthUnit.MinContent {
      ResolveIntrinsicAxisLength(
        child, child.FlexBasis, StyleField.FlexBasis, LengthDeclarations.Get(child), h, in req, frame, state)
    } else { LengthValue(child.FlexBasis, axis.Select(req.OwnerWidth, req.OwnerHeight)) }
    var (intrBasis, fromContent, isMinContent) = (false, false, false)
    if !Known(basis) {
      basis = Known(pref) ? pref : transfer
      if !Known(basis) {
        isMinContent = intrinsic == FlexMeasureMode.MinContent
        let sz = measureIntrinsicAxis(
          child, in req, h, isMinContent ? FlexConstraint.Minimum() : FlexConstraint{}, crossReq, frame, state)
        basis = axis.Select(sz.Width, sz.Height)
        intrBasis = (sz.ContentAxes & (h ? 1 : 2)) != 0
        fromContent = true
      }
    }
    var (usedMin, policyMin, needsAutoMin, autoMinCap) = (MathF.Max(dec, box.Min(h)), 0.0F, false, 0.0F)
    let mainMin = h ? child.MinWidth : child.MinHeight
    if (mainMin.Unit == LengthUnit.Unset || mainMin.Unit == LengthUnit.Auto)
      && child.OverflowX == Overflow.Visible && child.OverflowY == Overflow.Visible
      && !(h && child.Kind == NodeKind.Text && child.TextTrimming != TextTrimming.None) {
      let prefCap = MathF.Min(pref, maxV)
      if !chromeAutomaticMinimum && mainMin.Unit == LengthUnit.Unset && !child.HasFlexShrink && Known(pref) {
        policyMin = prefCap
      }
      if !Known(pref) || basis < prefCap || policyMin < prefCap && child.FlexShrink != 0.0F {
        var content = dec
        if child.HasCustomLayout && Known(pref) { content = pref }
        else if child.Children.Count > 0 || IsMeasured(child) {
          if isMinContent && !(rep && stretch) { content = basis }
          else if box.Ratio <= 0.0F && !(rep && stretch) && (fromContent || (Known(pref) && basis >= prefCap)) {
            needsAutoMin = true
            autoMinCap = Known(pref) ? prefCap : maxV
          } else {
            let sz = measureIntrinsicAxis(
              child, in req, h, FlexConstraint.Minimum(), rep && stretch ? FlexConstraint{} : crossReq, frame, state)
            content = axis.Select(sz.Width, sz.Height)
          }
        }
        if !needsAutoMin {
          if box.Ratio > 0.0F {
            if Known(box.Max(!h)) { content = MathF.Min(content, Transfer(box, box.Max(!h), h, rep)) }
            if box.Min(!h) > 0.0F { content = MathF.Max(content, Transfer(box, box.Min(!h), h, rep)) }
            if Known(transfer) { content = rep ? MathF.Min(content, transfer) : MathF.Max(content, transfer) }
          }
          if Known(pref) { content = MathF.Min(content, pref) }
          usedMin = MathF.Max(usedMin, MathF.Min(content, maxV))
        }
      }
    }
    state.Arena.Items[slot] = FlexItem{
      ChildIndex: childIdx, Base: basis, Decoration: dec,
      Hypothetical: MathF.Max(usedMin, MathF.Min(basis, maxV)),
      Minimum: usedMin, Maximum: maxV, PolicyMinimum: policyMin,
      Margin: box.Margin, AutoMargins: box.AutoMargins, Align: align, Stretch: stretch,
      IntrinsicBasis: intrBasis, NeedsAutoMin: needsAutoMin, AutoMinCap: autoMinCap, CrossRequest: crossReq
    }
  }

  private func resolveUsed(
    own float32, content float32, c FlexConstraint, box FlexBox, h bool, bit uint8, ref axes uint8) float32 {
    if Known(own) { return own }
    let capped = c.Mode == FlexMeasureMode.AtMost ? MathF.Min(content, c.Size) : content
    let used = box.Clamp(capped, h)
    if used == capped { axes |= bit }
    return used
  }

  private func axisLimit(inner float32, c FlexConstraint, maxV float32, dec float32) float32 ->
    Known(inner) ? inner : Inner(c.Mode == FlexMeasureMode.AtMost ? MathF.Min(maxV, c.Size) : maxV, dec)

  private func closeLine(
    arena FlexScratchArena, first int32, end int32, occ float32, ref widest float32, ref lines int32) {
    arena.Items[first].End = end
    arena.Items[first].Occupied = occ
    widest = MathF.Max(widest, occ)
    lines++
  }

  private func solveItem(
    child Node, ref req FlexRequest, horiz bool, in it FlexItem, crossC FlexConstraint,
    wantBase bool, arrange bool, frame uint64, state FlexThreadState) FlexSize {
    SetAxis(ref req, horiz, FlexConstraint.Exact(it.Main))
    SetAxis(ref req, !horiz, crossC)
    req.Baseline = wantBase
    let cm = arrange && it.IntrinsicBasis && it.Main == it.Base ? (horiz ? 1 : 2) : 0
    return Solve(child, ref req, arrange, frame, state, cm)
  }

  private func SolveFlex(
    node Node, ref request FlexRequest, box FlexBox, dir Direction,
    w float32, h float32, arrange bool, frame uint64, state FlexThreadState) FlexSize {
    let main = MainAxis(node, dir)
    let cross = CrossAxis(node, main, dir)
    let horiz = main.Horizontal
    let (ownMain, ownCross) = (main.Select(w, h), cross.Select(w, h))
    let (mainDec, crossDec) = (box.Decorations(horiz), box.Decorations(!horiz))
    let (innerW, innerH) = (Inner(w, box.Decorations(true)), Inner(h, box.Decorations(false)))
    let (innerMain, innerCross) = (main.Select(innerW, innerH), cross.Select(innerW, innerH))
    let (mainC, crossC) = horiz ? (request.Width, request.Height) : (request.Height, request.Width)
    let (mainGap, crossGap) = (Gap(node, horiz, innerMain), Gap(node, !horiz, innerCross))
    let wraps = node.FlexWrap != FlexWrap.NoWrap
    let lineLim = !Known(innerMain) && mainC.Mode == FlexMeasureMode.MinContent ? 0.0F
      : axisLimit(innerMain, mainC, box.Max(horiz), mainDec)
    let crossLim = axisLimit(innerCross, crossC, box.Max(!horiz), crossDec)
    var childReq = ChildRequest(in request, innerW, innerH, dir)
    let arena = state.Arena
    let scratchBase = arena.Reserve(node.Children.Count)
    var (slot, lineFirst, count, lines, occupied, widest, hasBase) = (scratchBase, -1, 0, 0, 0.0F, 0.0F, false)
    let wrapLim = wraps && Known(lineLim) ? lineLim + WrapTolerance(lineLim) : Single.NaN
    for i in 0 ... node.Children.Count {
      let child = node.Children[i]
      if !InFlow(child) { continue }
      PrepareItem(node, child, i, state, slot, in childReq, main, cross, innerCross, crossLim,
        mainC.Mode, crossC.Mode, frame)
      if arena.Items[slot].Align == AlignSelf.Baseline { hasBase = true }
      let outer = arena.Items[slot].Hypothetical + arena.Items[slot].Margin.Sum(horiz)
      if count > 0 && occupied + mainGap + outer > wrapLim {
        closeLine(arena, lineFirst, slot, occupied, ref widest, ref lines)
        count = 0
        occupied = 0.0F
        lineFirst = slot
      } else if count == 0 { lineFirst = slot }
      occupied += count == 0 ? outer : mainGap + outer
      count++
      slot++
    }
    if count > 0 { closeLine(arena, lineFirst, slot, occupied, ref widest, ref lines) }
    let mainBit = uint8(horiz ? 1 : 2)
    var contentAxes = uint8(0)
    var mainContent = widest + mainDec
    if !Known(ownMain) && mainDec > 0.0F && mainContent - mainDec < widest {
      mainContent = MathF.BitIncrement(mainContent)
    }
    let usedMain = resolveUsed(ownMain, mainContent, mainC, box, horiz, mainBit, ref contentAxes)
    let availMain = Inner(usedMain, mainDec)
    var (totalCross, baseSlot, lineSlot) = (0.0F, scratchBase, scratchBase)
    while lineSlot < slot {
      let end = arena.Items[lineSlot].End
      ResolveFlexibleLengths(node, arena, lineSlot, end, main, availMain, mainGap, in childReq, frame, state)
      var (lineCross, ascent, descent) = (0.0F, 0.0F, 0.0F)
      if wraps || !Known(ownCross) || hasBase {
        for s in lineSlot ... end {
          let it = arena.Items[s]
          let bAlign = it.Align == AlignSelf.Baseline
            && !cross.AutoStart(it.AutoMargins) && !cross.AutoEnd(it.AutoMargins)
          if lineSlot == scratchBase && baseSlot == scratchBase && bAlign
            && arena.Items[lineSlot].Align != AlignSelf.Baseline { baseSlot = s }
          if !wraps && Known(ownCross) && !bAlign { continue }
          let arrangeNow = arrange && !it.Stretch && !request.Baseline && it.Align != AlignSelf.Baseline
          let m = solveItem(node.Children[it.ChildIndex], ref childReq, horiz, in it, it.CrossRequest,
            bAlign || (request.Baseline && s == scratchBase), arrangeNow, frame, state)
          let (cs, mSum) = (cross.Select(m.Width, m.Height), it.Margin.Sum(!horiz))
          lineCross = MathF.Max(lineCross, cs + mSum)
          if bAlign {
            let st = it.Margin.Start(cross) + (cross.Reversed ? cs - m.Baseline : m.Baseline)
            ascent = MathF.Max(ascent, st)
            descent = MathF.Max(descent, cs + mSum - st)
          }
        }
      }
      let lc = MathF.Max(lineCross, ascent + descent)
      arena.Items[lineSlot].Ascent = ascent
      arena.Items[lineSlot].LineCross = lc
      totalCross += lc
      lineSlot = end
    }
    totalCross += crossGap * Math.Max(0, lines - 1)
    let usedCross = resolveUsed(
      ownCross, totalCross + crossDec, crossC, box, !horiz, uint8(3 ^ mainBit), ref contentAxes)
    var size = FlexSize{
      Width: horiz ? usedMain : usedCross, Height: horiz ? usedCross : usedMain,
      Baseline: horiz ? usedCross : usedMain, ContentAxes: contentAxes
    }
    if arrange || request.Baseline {
      PlaceLines(node, ref childReq, box, main, cross, state, scratchBase, slot, lines, baseSlot,
        mainGap, crossGap, totalCross, arrange, request.Baseline, frame, ref size)
    }
    arena.Release(scratchBase)
    return size
  }

  private func flexWeight(grow bool, child Node, basis float32, dec float32) float64 ->
    grow ? float64(child.FlexGrow) : float64(child.FlexShrink) * MathF.Max(0.0F, basis - dec)

  private func ResolveFlexibleLengths(
    node Node, arena FlexScratchArena, start int32, end int32, axis FlexAxis,
    avail float32, gap float32, in childReq FlexRequest, frame uint64, state FlexThreadState) {
    let grow = arena.Items[start].Occupied < avail
    if !grow {
      for s in start ... end {
        if !arena.Items[s].NeedsAutoMin { continue }
        let child = node.Children[arena.Items[s].ChildIndex]
        if child.FlexShrink != 0.0F {
          let sz = measureIntrinsicAxis(
            child, in childReq, axis.Horizontal, FlexConstraint.Minimum(), arena.Items[s].CrossRequest, frame, state)
          let lim = MathF.Min(axis.Select(sz.Width, sz.Height), arena.Items[s].AutoMinCap)
          arena.Items[s].Minimum = MathF.Max(arena.Items[s].Minimum, lim)
        }
        arena.Items[s].NeedsAutoMin = false
      }
    }
    let items = arena.Items
    let gaps = gap * (end - start - 1)
    var (initial, totalHyp, rem) = (float64(avail - gaps), float64(gaps), 0)
    for s in start ... end {
      let child = node.Children[items[s].ChildIndex]
      let basis = items[s].Base
      if !grow {
        items[s].Minimum = MathF.Max(items[s].Minimum, items[s].PolicyMinimum)
        items[s].Hypothetical = MathF.Max(items[s].Minimum, items[s].Hypothetical)
      }
      let (hyp, mSum) = (items[s].Hypothetical, items[s].Margin.Sum(axis.Horizontal))
      totalHyp += float64(hyp) + mSum
      let factor = float64(grow ? child.FlexGrow : child.FlexShrink)
      let frozen = factor == 0.0 || (grow ? basis > hyp : basis < hyp)
      items[s].Frozen = frozen
      items[s].Main = frozen ? hyp : basis
      initial -= float64(items[s].Main) + mSum
      if !frozen { rem++ }
    }
    if !grow && rem > 0 && totalHyp <= float64(avail) + float64(WrapTolerance(avail)) {
      for s in start ... end {
        items[s].Frozen = true
        items[s].Main = items[s].Hypothetical
      }
      rem = 0
    }
    while rem > 0 {
      var (free, factors, weights) = (float64(avail - gaps), 0.0, 0.0)
      for s in start ... end {
        let it = items[s]
        free -= it.Margin.Sum(axis.Horizontal)
        if it.Frozen { free -= it.Main }
        else {
          let child = node.Children[it.ChildIndex]
          factors += float64(grow ? child.FlexGrow : child.FlexShrink)
          weights += flexWeight(grow, child, it.Base, it.Decoration)
          free -= it.Base
        }
      }
      if factors < 1.0 && Math.Abs(initial * factors) < Math.Abs(free) { free = initial * factors }
      free = grow ? Math.Max(0.0, free) : Math.Min(0.0, free)
      var viol = 0.0
      for s in start ... end {
        let it = items[s]
        if it.Frozen { continue }
        let w = flexWeight(grow, node.Children[it.ChildIndex], it.Base, it.Decoration)
        let target = it.Base + (weights > 0.0 ? free * w / weights : 0.0)
        let clamped = Math.Max(it.Minimum, Math.Min(it.Maximum, target))
        items[s].Main = float32(clamped)
        let delta = clamped - target
        items[s].Violation = delta > 0.0 ? 1 : (delta < 0.0 ? -1 : 0)
        viol += delta
      }
      if viol == 0.0 { break }
      for s in start ... end {
        if !items[s].Frozen && (viol > 0.0 ? items[s].Violation > 0 : items[s].Violation < 0) {
          items[s].Frozen = true
          rem--
        }
      }
    }
  }

  private func WrapTolerance(extent float32) float32 -> MathF.Max(1e-4F, extent * 1e-6F)

  private func PlaceLines(
    node Node, ref req FlexRequest, box FlexBox, main FlexAxis, cross FlexAxis,
    state FlexThreadState, scratchBase int32, arenaEnd int32, lines int32, baseSlot int32,
    mainGap float32, crossGap float32, totalCross float32, arrange bool, baseline bool,
    frame uint64, ref result FlexSize) {
    let (arena, horiz) = (state.Arena, main.Horizontal)
    let (mainExt, crossExt) = (main.Select(result.Width, result.Height), cross.Select(result.Width, result.Height))
    let innerMain = Inner(mainExt, box.Decorations(horiz))
    let innerCross = Inner(crossExt, box.Decorations(!horiz))
    let (lineFree, nowrap) = (innerCross - totalCross, node.FlexWrap == FlexWrap.NoWrap)
    let stretch = !nowrap && node.AlignContent == AlignContent.Stretch && lines > 0 && lineFree > 0.0F
      ? lineFree / lines : 0.0F
    let ac = node.AlignContent
    let dist = ac == AlignContent.Center ? JustifyContent.Center : ac == AlignContent.End ? JustifyContent.End
      : ac == AlignContent.SpaceBetween ? JustifyContent.SpaceBetween : ac == AlignContent.SpaceAround ? JustifyContent.SpaceAround : JustifyContent.Start
    var lineSpacing float32
    var lineStart = box.Padding.Start(cross) + box.Border.Start(cross)
    if !nowrap { lineStart += Distribute(dist, lineFree, lines, out lineSpacing) }
    var lineSlot = scratchBase
    while lineSlot < arenaEnd {
      let end = arena.Items[lineSlot].End
      let (count, lineAsc) = (end - lineSlot, arena.Items[lineSlot].Ascent)
      let lineCross = nowrap ? innerCross : arena.Items[lineSlot].LineCross + stretch
      var (free, autoCount) = (innerMain - mainGap * (count - 1), 0)
      for s in lineSlot ... end {
        let it = arena.Items[s]
        free -= it.Main + it.Margin.Sum(horiz)
        if main.AutoStart(it.AutoMargins) { autoCount++ }
        if main.AutoEnd(it.AutoMargins) { autoCount++ }
      }
      let autoSp = autoCount > 0 && free > 0.0F ? free / autoCount : 0.0F
      var spacing float32
      var start = box.Padding.Start(main) + box.Border.Start(main)
      if autoSp == 0.0F && node.JustifyContent != JustifyContent.Start {
        start += Distribute(node.JustifyContent, free, count, out spacing)
      }
      for s in lineSlot ... end {
        let it = arena.Items[s]
        let (child, m, mask) = (node.Children[it.ChildIndex], it.Margin, it.AutoMargins)
        let isBase = s == baseSlot && baseline
        if arrange || isBase {
          let crossC = it.Stretch ? FlexConstraint.Exact(lineCross - m.Sum(!horiz)) : it.CrossRequest
          let measured = solveItem(
            child, ref req, horiz, in it, crossC, isBase || it.Align == AlignSelf.Baseline, arrange, frame, state)
          let cs = cross.Select(measured.Width, measured.Height)
          let (freeC, cmStart) = (lineCross - cs - m.Sum(!horiz), m.Start(cross))
          let (cAutoS, cAutoE) = (cross.AutoStart(mask), cross.AutoEnd(mask))
          let off = cAutoS || cAutoE ? (cAutoS ? MathF.Max(0.0F, freeC) / (cAutoE ? 2.0F : 1.0F) : 0.0F)
            : it.Align == AlignSelf.End ? freeC : it.Align == AlignSelf.Center ? freeC * 0.5F
            : it.Align == AlignSelf.Baseline
              ? lineAsc - cmStart - (cross.Reversed ? cs - measured.Baseline : measured.Baseline) : 0.0F
          let cPos = cross.Offset(crossExt, lineStart + cmStart + off, cs)
          let mPos = main.Offset(mainExt, start + m.Start(main) + (main.AutoStart(mask) ? autoSp : 0.0F), it.Main)
          let x = (horiz ? mPos : cPos) + RelativeOffset(child, true, req.OwnerWidth, req.Direction)
          let y = (horiz ? cPos : mPos) + RelativeOffset(child, false, req.OwnerHeight, req.Direction)
          if arrange { setRawPos(child, x, y) }
          if isBase {
            result.Baseline = y + measured.Baseline
            result.TextBaseline = measured.TextBaseline
          }
        }
        start += it.Main + m.Sum(horiz) + mainGap + spacing
          + (main.AutoStart(mask) ? autoSp : 0.0F) + (main.AutoEnd(mask) ? autoSp : 0.0F)
      }
      if !arrange { return }
      lineStart += lineCross + crossGap + lineSpacing
      lineSlot = end
    }
  }
}
