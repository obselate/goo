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
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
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
        internal prop UsesChromiumAutomaticMinimum bool {
            get -> chromeAutomaticMinimum
        }
    }

    private func InFlow(node Node) bool -> !node.IsPortal &&
        node.Display != Display.None &&
        node.Position != PositionType.Absolute

    private func SetAxis(ref request FlexRequest, horizontal bool, constraint FlexConstraint) {
        if horizontal {
            request.Width = constraint
        } else {
            request.Height = constraint
        }
    }

    private func PrepareItem(
        parent Node,
        child Node,
        childIndex int32,
        state FlexThreadState,
        slot int32,
        in request FlexRequest,
        axis FlexAxis,
        crossAxis FlexAxis,
        crossSize float32,
        crossLimit float32,
        intrinsic FlexMeasureMode,
        crossMode FlexMeasureMode,
        frame uint64
    ) {
        var box = ResolveBox(child, in request)
        if child.HasRelativeLengths {
            ResolveIntrinsicBox(ref box, child, in request, frame, state)
        }
        let horizontal = axis.Horizontal
        let mainBasis = axis.Select(request.OwnerWidth, request.OwnerHeight)
        let preferred = axis.Select(box.Width, box.Height)
        let cross = crossAxis.Select(box.Width, box.Height)
        let align = Alignment(parent, child, axis)
        let stretch = align == AlignSelf.Stretch && !Known(cross)
        && !crossAxis.AutoStart(box.AutoMargins) && !crossAxis.AutoEnd(box.AutoMargins)
        let crossRequest = if stretch && parent.FlexWrap == FlexWrap.NoWrap && Known(crossSize) {
            FlexConstraint.Exact(crossSize - box.Margin.Sum(!horizontal))
        } else if !Known(cross) && crossMode == FlexMeasureMode.MinContent {
            FlexConstraint.Minimum()
        } else if !horizontal && !Known(cross) {
            FlexConstraint.Cap(crossLimit - box.Margin.Sum(true))
        } else {
            FlexConstraint{}
        }
        let decorations = box.Decorations(horizontal)
        let replaced = child.Kind == NodeKind.Image || child.HasVectorState
        let definiteCross = Known(cross) ? cross : (
            crossRequest.Mode == FlexMeasureMode.Exactly ? crossRequest.Size : Single.NaN
        )
        let transfer = box.Ratio > 0.0F && Known(definiteCross)
        ? Transfer(box, box.Clamp(definiteCross, !horizontal), horizontal, replaced) : Single.NaN
        let minimum = horizontal ? box.MinWidth : box.MinHeight
        let maximum = horizontal ? box.MaxWidth : box.MaxHeight
        var basis = if child.HasRelativeLengths && child.FlexBasis.Unit >= LengthUnit.MinContent {
            ResolveIntrinsicAxisLength(
                child, child.FlexBasis, StyleField.FlexBasis, LengthDeclarations.Get(child), horizontal, in request, frame, state
            )
        } else {
            ProjectedValue(child.FlexBasis, StyleField.FlexBasis, LengthDeclarations.Get(child), mainBasis)
        }
        var intrinsicBasis = false
        var basisFromContent = false
        var basisIsMinContent = false
        if !Known(basis) {
            basis = Known(preferred) ? preferred : transfer
            if !Known(basis) {
                var intrinsicRequest = request
                SetAxis(ref intrinsicRequest, !horizontal, crossRequest)
                SetAxis(
                    ref intrinsicRequest,
                    horizontal,
                    intrinsic == FlexMeasureMode.MinContent ? FlexConstraint.Minimum() : FlexConstraint{}
                )
                intrinsicRequest.Override = horizontal ? FlexOverride.WidthIntrinsic : FlexOverride.HeightIntrinsic
                let size = Solve(child, ref intrinsicRequest, false, frame, state)
                basis = axis.Select(size.Width, size.Height)
                intrinsicBasis = (size.ContentAxes & (horizontal ? 1 : 2)) != 0
                basisFromContent = true
                basisIsMinContent = intrinsic == FlexMeasureMode.MinContent
            }
        }
        var usedMin = MathF.Max(decorations, minimum)
        var policyMin = 0.0F
        var needsAutoMin = false
        var autoMinCap = 0.0F
        let mainMin = horizontal ? child.MinWidth : child.MinHeight
        if (mainMin.Unit == LengthUnit.Unset || mainMin.Unit == LengthUnit.Auto)
        && child.OverflowX == Overflow.Visible && child.OverflowY == Overflow.Visible
        && !(horizontal && child.Kind == NodeKind.Text && child.TextTrimming != TextTrimming.None) {
            if !chromeAutomaticMinimum && mainMin.Unit == LengthUnit.Unset && Known(preferred) {
                policyMin = MathF.Min(preferred, maximum)
            }
            if !Known(preferred) || basis < MathF.Min(preferred, maximum)
            || policyMin < MathF.Min(preferred, maximum) && child.FlexShrink != 0.0F {
                var content = decorations
                var deferred = false
                if child.HasCustomLayout && Known(preferred) {
                    content = preferred
                } else if child.Children.Count > 0 || IsMeasured(child) {
                    if basisIsMinContent && !(replaced && stretch) {
                        content = basis
                    } else if box.Ratio <= 0.0F && !(replaced && stretch)
                    && (basisFromContent || (Known(preferred) && basis >= MathF.Min(preferred, maximum))) {
                        deferred = true
                        needsAutoMin = true
                        autoMinCap = Known(preferred) ? MathF.Min(preferred, maximum) : maximum
                    } else {
                        var intrinsicRequest = request
                        SetAxis(ref intrinsicRequest, !horizontal, replaced && stretch ? FlexConstraint{} : crossRequest)
                        SetAxis(ref intrinsicRequest, horizontal, FlexConstraint.Minimum())
                        intrinsicRequest.Override = horizontal ? FlexOverride.WidthIntrinsic : FlexOverride.HeightIntrinsic
                        let size = Solve(child, ref intrinsicRequest, false, frame, state)
                        content = axis.Select(size.Width, size.Height)
                    }
                }
                if !deferred {
                    if box.Ratio > 0.0F {
                        let crossMin = !horizontal ? box.MinWidth : box.MinHeight
                        let crossMax = !horizontal ? box.MaxWidth : box.MaxHeight
                        if Known(crossMax) {
                            content = MathF.Min(content, Transfer(box, crossMax, horizontal, replaced))
                        }
                        if crossMin > 0.0F {
                            content = MathF.Max(content, Transfer(box, crossMin, horizontal, replaced))
                        }
                        if Known(transfer) {
                            content = replaced ? MathF.Min(content, transfer) : MathF.Max(content, transfer)
                        }
                    }
                    if Known(preferred) {
                        content = MathF.Min(content, preferred)
                    }
                    usedMin = MathF.Max(usedMin, MathF.Min(content, maximum))
                }
            }
        }
        state.Arena.Items[slot] = FlexItem{
            ChildIndex: childIndex,
            Base: basis,
            Decoration: decorations,
            Hypothetical: MathF.Max(usedMin, MathF.Min(basis, maximum)),
            Minimum: usedMin,
            Maximum: maximum,
            PolicyMinimum: policyMin,
            Margin: box.Margin,
            AutoMargins: box.AutoMargins,
            Align: align,
            Stretch: stretch,
            IntrinsicBasis: intrinsicBasis,
            NeedsAutoMin: needsAutoMin,
            AutoMinCap: autoMinCap,
            CrossRequest: crossRequest
        }
    }

    private func SolveFlex(
        node Node,
        ref request FlexRequest,
        box FlexBox,
        direction Direction,
        width float32,
        height float32,
        arrange bool,
        frame uint64,
        state FlexThreadState
    ) FlexSize {
        let main = MainAxis(node, direction)
        let cross = CrossAxis(node, main, direction)
        let horizontal = main.Horizontal
        let ownMain = main.Select(width, height)
        let ownCross = cross.Select(width, height)
        let mainDecorations = box.Decorations(horizontal)
        let crossDecorations = box.Decorations(!horizontal)
        let innerWidth = Inner(width, box.Decorations(true))
        let innerHeight = Inner(height, box.Decorations(false))
        let innerMain = main.Select(innerWidth, innerHeight)
        let innerCross = cross.Select(innerWidth, innerHeight)
        let mainConstraint = horizontal ? request.Width : request.Height
        let crossConstraint = horizontal ? request.Height : request.Width
        let maxMain = horizontal ? box.MaxWidth : box.MaxHeight
        let maxCross = horizontal ? box.MaxHeight : box.MaxWidth
        let mainGap = Gap(node, horizontal, innerMain)
        let crossGap = Gap(node, !horizontal, innerCross)
        let wraps = node.FlexWrap != FlexWrap.NoWrap
        let lineLimit = if Known(innerMain) {
            innerMain
        } else if mainConstraint.Mode == FlexMeasureMode.MinContent {
            0.0F
        } else {
            Inner(
                mainConstraint.Mode == FlexMeasureMode.AtMost ? MathF.Min(maxMain, mainConstraint.Size) : maxMain,
                mainDecorations
            )
        }
        let crossLimit = Known(innerCross) ? innerCross
        : Inner(
            crossConstraint.Mode == FlexMeasureMode.AtMost ? MathF.Min(maxCross, crossConstraint.Size) : maxCross,
            crossDecorations
        )
        var childRequest = ChildRequest(in request, innerWidth, innerHeight, direction)
        let arena = state.Arena
        let scratchBase = arena.Reserve(node.Children.Count)
        var slot = scratchBase
        var lineFirstSlot = -1
        var count = 0
        var lines = 0
        var occupied = 0.0F
        var widest = 0.0F
        var hasBaseline = false
        let wrapLimit = wraps && Known(lineLimit) ? lineLimit + WrapTolerance(lineLimit) : Single.NaN
        for index in 0 ... node.Children.Count {
            let child = node.Children[index]
            if !InFlow(child) {
                continue
            }
            PrepareItem(
                node,
                child,
                index,
                state,
                slot,
                in childRequest,
                main,
                cross,
                innerCross,
                crossLimit,
                mainConstraint.Mode,
                crossConstraint.Mode,
                frame
            )
            if arena.Items[slot].Align == AlignSelf.Baseline {
                hasBaseline = true
            }
            let outer = arena.Items[slot].Hypothetical + arena.Items[slot].Margin.Sum(horizontal)
            if count > 0 && occupied + mainGap + outer > wrapLimit {
                arena.Items[lineFirstSlot].End = slot
                arena.Items[lineFirstSlot].Occupied = occupied
                widest = MathF.Max(widest, occupied)
                lines++
                count = 0
                occupied = 0.0F
                lineFirstSlot = slot
            } else if count == 0 {
                lineFirstSlot = slot
            }
            occupied += count == 0 ? outer : mainGap + outer
            count++
            slot++
        }
        let arenaEnd = slot
        if count > 0 {
            arena.Items[lineFirstSlot].End = arenaEnd
            arena.Items[lineFirstSlot].Occupied = occupied
            widest = MathF.Max(widest, occupied)
            lines++
        }
        let mainAxis = uint8(horizontal ? 1 : 2)
        var contentAxes uint8
        let usedMain = if Known(ownMain) {
            ownMain
        } else {
            var content = widest + mainDecorations
            if mainDecorations > 0.0F && content - mainDecorations < widest {
                content = MathF.BitIncrement(content)
            }
            let capped = mainConstraint.Mode == FlexMeasureMode.AtMost ? MathF.Min(content, mainConstraint.Size) : content
            let used = box.Clamp(capped, horizontal)
            if used == capped { contentAxes = mainAxis }
            used
        }
        let availableMain = Inner(usedMain, mainDecorations)
        var totalCross = 0.0F
        var baselineSlot = scratchBase
        var lineSlot = scratchBase
        while lineSlot < arenaEnd {
            let end = arena.Items[lineSlot].End
            ResolveFlexibleLengths(node, arena, lineSlot, end, main, availableMain, mainGap, in childRequest, frame, state)
            if !wraps && Known(ownCross) && !hasBaseline {
                arena.Items[lineSlot].Ascent = 0.0F
                arena.Items[lineSlot].LineCross = 0.0F
                lineSlot = end
                continue
            }
            var lineCross = 0.0F
            var ascent = 0.0F
            var descent = 0.0F
            for itemSlot in lineSlot ... end {
                let item = arena.Items[itemSlot]
                let child = node.Children[item.ChildIndex]
                let baselineAlign = item.Align == AlignSelf.Baseline
                && !cross.AutoStart(item.AutoMargins) && !cross.AutoEnd(item.AutoMargins)
                if lineSlot == scratchBase && baselineSlot == scratchBase && baselineAlign
                && arena.Items[lineSlot].Align != AlignSelf.Baseline {
                    baselineSlot = itemSlot
                }
                if !wraps && Known(ownCross) && !baselineAlign {
                    continue
                }
                let arrangeNow = arrange && !item.Stretch && !request.Baseline && item.Align != AlignSelf.Baseline
                SetAxis(ref childRequest, horizontal, FlexConstraint.Exact(item.Main))
                SetAxis(ref childRequest, !horizontal, item.CrossRequest)
                childRequest.Baseline = baselineAlign || (request.Baseline && itemSlot == scratchBase)
                let contentMain = arrangeNow && item.IntrinsicBasis && item.Main == item.Base
                    ? (horizontal ? 1 : 2) : 0
                let margins = item.Margin
                let measured = Solve(child, ref childRequest, arrangeNow, frame, state, contentMain)
                let crossSize = cross.Select(measured.Width, measured.Height)
                lineCross = MathF.Max(lineCross, crossSize + margins.Sum(!horizontal))
                if baselineAlign {
                    let logicalBaseline = cross.Reversed ? crossSize - measured.Baseline : measured.Baseline
                    let start = margins.Start(cross) + logicalBaseline
                    ascent = MathF.Max(ascent, start)
                    descent = MathF.Max(descent, crossSize + margins.Sum(!horizontal) - start)
                }
            }
            let computedLineCross = MathF.Max(lineCross, ascent + descent)
            arena.Items[lineSlot].Ascent = ascent
            arena.Items[lineSlot].LineCross = computedLineCross
            totalCross += computedLineCross
            lineSlot = end
        }
        totalCross += crossGap * Math.Max(0, lines - 1)
        let usedCross = if Known(ownCross) {
            ownCross
        } else {
            let content = totalCross + crossDecorations
            let capped = crossConstraint.Mode == FlexMeasureMode.AtMost ? MathF.Min(content, crossConstraint.Size) : content
            let used = box.Clamp(capped, !horizontal)
            if used == capped { contentAxes |= uint8(3 ^ mainAxis) }
            used
        }
        var size = FlexSize{
            Width: horizontal ? usedMain : usedCross,
            Height: horizontal ? usedCross : usedMain,
            ContentAxes: contentAxes
        }
        size.Baseline = size.Height
        if arrange || request.Baseline {
            PlaceLines(
                node,
                ref childRequest,
                box,
                main,
                cross,
                state,
                scratchBase,
                arenaEnd,
                lines,
                baselineSlot,
                mainGap,
                crossGap,
                totalCross,
                arrange,
                request.Baseline,
                frame,
                ref size
            )
        }
        arena.Release(scratchBase)
        return size
    }

    private func ResolveFlexibleLengths(
        node Node,
        arena FlexScratchArena,
        start int32,
        end int32,
        axis FlexAxis,
        available float32,
        gap float32,
        in childRequest FlexRequest,
        frame uint64,
        state FlexThreadState
    ) {
        let count = end - start
        let grow = arena.Items[start].Occupied < available
        if !grow {
            for slot in start ... end {
                if arena.Items[slot].NeedsAutoMin {
                    let child = node.Children[arena.Items[slot].ChildIndex]
                    if child.FlexShrink != 0.0F {
                        var intrinsicRequest = childRequest
                        SetAxis(ref intrinsicRequest, !axis.Horizontal, arena.Items[slot].CrossRequest)
                        SetAxis(ref intrinsicRequest, axis.Horizontal, FlexConstraint.Minimum())
                        intrinsicRequest.Override = axis.Horizontal ? FlexOverride.WidthIntrinsic : FlexOverride.HeightIntrinsic
                        let size = Solve(child, ref intrinsicRequest, false, frame, state)
                        let content = axis.Select(size.Width, size.Height)
                        arena.Items[slot].Minimum = MathF.Max(
                            arena.Items[slot].Minimum,
                            MathF.Min(content, arena.Items[slot].AutoMinCap)
                        )
                    }
                    arena.Items[slot].NeedsAutoMin = false
                }
            }
        }
        let items = arena.Items
        let gaps = gap * (count - 1)
        var initial = float64(available - gaps)
        var totalHypothetical = float64(gaps)
        var remaining = 0
        for slot in start ... end {
            let child = node.Children[items[slot].ChildIndex]
            let basis = items[slot].Base
            if !grow {
                items[slot].Minimum = MathF.Max(items[slot].Minimum, items[slot].PolicyMinimum)
                items[slot].Hypothetical = MathF.Max(items[slot].Minimum, items[slot].Hypothetical)
            }
            let hypothetical = items[slot].Hypothetical
            totalHypothetical += float64(hypothetical) + items[slot].Margin.Sum(axis.Horizontal)
            let factor = float64(grow ? child.FlexGrow : child.FlexShrink)
            let frozen = factor == 0.0 || (grow ? basis > hypothetical : basis < hypothetical)
            items[slot].Frozen = frozen
            items[slot].Main = frozen ? hypothetical : basis
            initial -= float64(items[slot].Main) + items[slot].Margin.Sum(axis.Horizontal)
            if !frozen {
                remaining++
            }
        }
        if !grow && remaining > 0 && totalHypothetical <= float64(available) + float64(WrapTolerance(available)) {
            for slot in start ... end {
                items[slot].Frozen = true
                items[slot].Main = items[slot].Hypothetical
            }
            remaining = 0
        }
        while remaining > 0 {
            var free = float64(available - gaps)
            var factors = 0.0
            var weights = 0.0
            for slot in start ... end {
                let item = items[slot]
                let child = node.Children[item.ChildIndex]
                free -= item.Margin.Sum(axis.Horizontal)
                if item.Frozen {
                    free -= item.Main
                } else {
                    let factor = float64(grow ? child.FlexGrow : child.FlexShrink)
                    factors += factor
                    weights += grow ? factor : factor * MathF.Max(
                        0.0F,
                        item.Base - item.Decoration
                    )
                    free -= item.Base
                }
            }
            if factors < 1.0 && Math.Abs(initial * factors) < Math.Abs(free) {
                free = initial * factors
            }
            free = grow ? Math.Max(0.0, free) : Math.Min(0.0, free)
            var violation = 0.0
            for slot in start ... end {
                let item = items[slot]
                if item.Frozen {
                    continue
                }
                let child = node.Children[item.ChildIndex]
                let basis = item.Base
                let weight = grow ? float64(child.FlexGrow) : float64(child.FlexShrink) * MathF.Max(
                    0.0F,
                    basis - item.Decoration
                )
                let target = basis + (weights > 0.0 ? free * weight / weights : 0.0)
                let clamped = Math.Max(item.Minimum, Math.Min(item.Maximum, target))
                items[slot].Main = float32(clamped)
                let delta = clamped - target
                items[slot].Violation = delta > 0.0 ? 1 : (delta < 0.0 ? -1 : 0)
                violation += delta
            }
            if violation == 0.0 {
                break
            }
            for slot in start ... end {
                if items[slot].Frozen {
                    continue
                }
                if (violation > 0.0 && items[slot].Violation > 0)
                || (violation < 0.0 && items[slot].Violation < 0) {
                    items[slot].Frozen = true
                    remaining--
                }
            }
        }
    }

    private func WrapTolerance(extent float32) float32 -> MathF.Max(1e-4F, extent * 1e-6F)

    private func PlaceLines(
        node Node,
        ref request FlexRequest,
        box FlexBox,
        main FlexAxis,
        cross FlexAxis,
        state FlexThreadState,
        scratchBase int32,
        arenaEnd int32,
        lines int32,
        baselineSlot int32,
        mainGap float32,
        crossGap float32,
        totalCross float32,
        arrange bool,
        baseline bool,
        frame uint64,
        ref result FlexSize
    ) {
        let arena = state.Arena
        let horizontal = main.Horizontal
        let mainExtent = main.Select(result.Width, result.Height)
        let crossExtent = cross.Select(result.Width, result.Height)
        let innerMain = Inner(mainExtent, box.Decorations(horizontal))
        let innerCross = Inner(crossExtent, box.Decorations(!horizontal))
        let lineFree = innerCross - totalCross
        let nowrap = node.FlexWrap == FlexWrap.NoWrap
        let stretch = !nowrap &&
            node.AlignContent == AlignContent.Stretch &&
            lines > 0 &&
            lineFree > 0.0F ? lineFree / lines : 0.0F
        let distribution = switch node.AlignContent {
            case AlignContent.Center: JustifyContent.Center
            case AlignContent.End: JustifyContent.End
            case AlignContent.SpaceBetween: JustifyContent.SpaceBetween
            case AlignContent.SpaceAround: JustifyContent.SpaceAround
            case _: JustifyContent.Start
        }
        var lineSpacing float32
        var lineStart = box.Padding.Start(cross) + box.Border.Start(cross)
        if !nowrap {
            lineStart += Distribute(distribution, lineFree, lines, out lineSpacing)
        }
        var lineSlot = scratchBase
        while lineSlot < arenaEnd {
            let end = arena.Items[lineSlot].End
            let count = end - lineSlot
            let lineAscent = arena.Items[lineSlot].Ascent
            let lineCross = nowrap ? innerCross : arena.Items[lineSlot].LineCross + stretch
            var free = innerMain - mainGap * (count - 1)
            var autoCount = 0
            for slot in lineSlot ... end {
                let item = arena.Items[slot]
                free -= item.Main + item.Margin.Sum(horizontal)
                if item.AutoMargins != 0 {
                    if main.AutoStart(item.AutoMargins) {
                        autoCount++
                    }
                    if main.AutoEnd(item.AutoMargins) {
                        autoCount++
                    }
                }
            }
            let autoSpace = autoCount > 0 && free > 0.0F ? free / autoCount : 0.0F
            var spacing float32
            var start = box.Padding.Start(main) + box.Border.Start(main)
            if autoSpace == 0.0F && node.JustifyContent != JustifyContent.Start {
                start += Distribute(node.JustifyContent, free, count, out spacing)
            }
            for slot in lineSlot ... end {
                let item = arena.Items[slot]
                let child = node.Children[item.ChildIndex]
                let margins = item.Margin
                let mask = item.AutoMargins
                let mainSize = item.Main
                let isBaseline = slot == baselineSlot && baseline
                let crossAutoStart = cross.AutoStart(mask)
                let crossAutoEnd = cross.AutoEnd(mask)
                if arrange || isBaseline {
                    SetAxis(ref request, horizontal, FlexConstraint.Exact(mainSize))
                    SetAxis(
                        ref request,
                        !horizontal,
                        item.Stretch
                        ? FlexConstraint.Exact(lineCross - margins.Sum(!horizontal)) : item.CrossRequest
                    )
                    request.Baseline = isBaseline || item.Align == AlignSelf.Baseline
                    let contentMain = arrange && item.IntrinsicBasis && mainSize == item.Base
                    ? (horizontal ? 1 : 2) : 0
                    let measured = Solve(child, ref request, arrange, frame, state, contentMain)
                    let crossSize = cross.Select(measured.Width, measured.Height)
                    let childBaseline = measured.Baseline
                    let freeCross = lineCross - crossSize - margins.Sum(!horizontal)
                    let crossMargin = margins.Start(cross)
                    let align = item.Align
                    let offset = if crossAutoStart || crossAutoEnd {
                        crossAutoStart ? MathF.Max(0.0F, freeCross) / (crossAutoEnd ? 2.0F : 1.0F) : 0.0F
                    } else if align == AlignSelf.End {
                        freeCross
                    } else if align == AlignSelf.Center {
                        freeCross * 0.5F
                    } else if align == AlignSelf.Baseline {
                        lineAscent - crossMargin - (cross.Reversed ? crossSize - childBaseline : childBaseline)
                    } else {
                        0.0F
                    }
                    let crossPosition = cross.Offset(crossExtent, lineStart + crossMargin + offset, crossSize)
                    let mainPosition = main.Offset(
                        mainExtent,
                        start + margins.Start(main) + (main.AutoStart(mask) ? autoSpace : 0.0F),
                        mainSize
                    )
                    let x = (horizontal ? mainPosition : crossPosition) +
                        RelativeOffset(child, true, request.OwnerWidth, direction: request.Direction)
                    let y = (horizontal ? crossPosition : mainPosition) +
                        RelativeOffset(child, false, request.OwnerHeight, direction: request.Direction)
                    if arrange && (child.LogicalLayout.Raw.X != x || child.LogicalLayout.Raw.Y != y) {
                        child.LogicalLayout.Raw.X = x
                        child.LogicalLayout.Raw.Y = y
                        child.LogicalLayout.RawMoved = true
                    }
                    if isBaseline {
                        result.Baseline = y + childBaseline
                        result.TextBaseline = measured.TextBaseline
                    }
                }
                start += mainSize + margins.Sum(horizontal) + mainGap + spacing
                + (main.AutoStart(mask) ? autoSpace : 0.0F) + (main.AutoEnd(mask) ? autoSpace : 0.0F)
            }
            if !arrange {
                return
            }
            lineStart += lineCross + crossGap + lineSpacing
            lineSlot = end
        }
    }
}
