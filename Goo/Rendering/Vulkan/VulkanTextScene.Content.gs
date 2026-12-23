package Goo

import System
import System.Collections.Generic

internal unsafe sealed partial class VulkanTextScene {
  private func LineBaseline(top float32, h float32, asc float32, desc float32) float32 ->
    top + (h - (desc - asc)) * 0.5F - asc

  private func EmitRunBackgrounds(
    frame SceneFrame, runs IReadOnlyList[TextPaintRun], lx float32, ly float32,
    lh float32, opacity float32, xform int32) {
    var active = false
    var activeCol = Color.Transparent
    var sx = 0.0F
    var ex = 0.0F
    for i in 0 ... runs.Count {
      let run = runs[i]
      let bg = run.Style.BackgroundColor
      let rw = run.Shape?.Width ?? 0.0F
      let empty = bg.A == uint8(0) || rw <= 0.0F
      let rs = run.X
      let re = rs + rw
      if !empty && active && bg == activeCol && rs <= ex + 0.5F {
        if re > ex { ex = re }
        continue
      }
      if active {
        AddSolid(frame, ConservativeBounds{ X: lx + sx, Y: ly, Width: ex - sx, Height: lh },
          activeCol, opacity, xform)
      }
      active = !empty
      if !empty {
        activeCol = bg
        sx = rs
        ex = re
      }
    }
    if active {
      AddSolid(frame, ConservativeBounds{ X: lx + sx, Y: ly, Width: ex - sx, Height: lh },
        activeCol, opacity, xform)
    }
  }

  private func EmitTextRangeRects(
    frame SceneFrame, node Node, textRange TextRange, focusRing bool, opacity float32, xform int32) {
    TextGeometryQueries.Prepare(node)
    let local = stackalloc[64]ElementRect
    if !TextGeometryQueries.CopyRangeRects(
        node, textRange, TextCoordinateSpace.Element, local, out var req) { return }
    let rects Span[ElementRect] = req > local.Length ? [req]ElementRect : local
    if req > local.Length {
      TextGeometryQueries.CopyRangeRects(node, textRange, TextCoordinateSpace.Element, rects, out req)
    }
    if !focusRing {
      for i in 0 ... req {
        let r = rects[i]
        AddSolid(frame, ConservativeBounds{
          X: node.Rect.X + float32(r.X), Y: node.Rect.Y + float32(r.Y),
          Width: float32(r.Width), Height: float32(r.Height),
        }, node.SelectionColor, opacity, xform)
      }
      return
    }
    let packed = PackedColor(node.OutlineColor.A > uint8(0) ? node.OutlineColor : node.Color, opacity)
    if (packed >> 24) == 0u { return }
    for i in 0 ... req {
      let r = rects[i]
      frame.AddPerEdgeBorder(PerEdgeBorderRecord{
        Bounds: ConservativeBounds{
          X: node.Rect.X + float32(r.X) - 1.0F, Y: node.Rect.Y + float32(r.Y) - 1.0F,
          Width: float32(r.Width) + 2.0F, Height: float32(r.Height) + 2.0F,
        },
        TopWidth: 1.5F, RightWidth: 1.5F, BottomWidth: 1.5F, LeftWidth: 1.5F,
        RadiusTopLeft: 2.0F, RadiusTopRight: 2.0F, RadiusBottomRight: 2.0F, RadiusBottomLeft: 2.0F,
        TopColor: packed, RightColor: packed, BottomColor: packed, LeftColor: packed,
        Style: uint32(int32(BorderStyle.Solid)), TransformIndex: xform,
      })
    }
  }

  private func ApplyLineFade(
    frame SceneFrame, useFade bool, lineW float32, cw float32,
    clamped bool, isLast bool, baseClip int32, fadeClip int32) {
    if useFade {
      frame.SetActiveClipChain(lineW > cw + 0.5F || (clamped && isLast) ? fadeClip : baseClip)
    }
  }

  private func EmitRichRuns(
    frame SceneFrame, runs IReadOnlyList[TextPaintRun], lx float32, baseY float32,
    opacity float32, xform int32, ref complete bool) bool {
    for i in 0 ... runs.Count {
      let run = runs[i]
      guard let shape = run.Shape else { continue }
      let st = run.Style
      if !EmitShapeWithStyle(frame, shape, st.FontSize, lx + run.X, baseY, st.Color, opacity,
          xform, st.StrokeWidth, st.StrokeColor, st.Shadows, ref complete) { return false }
      if st.Color.A > uint8(0) && st.Decoration != TextDecoration.None {
        if let segs = run.DecorationSegments && HasVisibleGlyphs(shape) {
          let col = PackedColor(st.Color, opacity)
          var j = 0
          while j + 1 < segs.Length {
            AddDecorations(frame, st.Decoration, lx + run.X + segs[j], lx + run.X + segs[j + 1],
              baseY, shape.Ascent, shape.Descent, col, xform)
            j += 2
          }
        }
      }
    }
    return true
  }

  private func EmitStyledPlain(
    frame SceneFrame, shape ShapedText, fontSize float32, lx float32, baseY float32,
    color Color, opacity float32, xform int32, strokeW float32, strokeCol Color,
    shadows []?BoxShadow, deco TextDecoration, ref complete bool) bool {
    if !EmitShapeWithStyle(frame, shape, fontSize, lx, baseY, color, opacity,
        xform, strokeW, strokeCol, shadows, ref complete) { return false }
    if color.A > uint8(0) && deco != TextDecoration.None {
      let col = PackedColor(color, opacity)
      for run in shape.Runs {
        if !HasVisibleGlyph(run) { continue }
        AddDecorations(frame, deco, lx + MathF.Min(run.VisualStart, run.VisualEnd),
          lx + MathF.Max(run.VisualStart, run.VisualEnd), baseY, shape.Ascent, shape.Descent, col, xform)
      }
    }
    return true
  }

  private func EmitNodePlain(
    frame SceneFrame, node Node, shape ShapedText, fontSize float32, lx float32, baseY float32,
    opacity float32, xform int32, placeholder bool, ref complete bool) bool {
    let phCol = placeholder ? node.PlaceholderColor : nil
    let col = phCol ?? node.Color
    let op = placeholder && phCol == nil ? opacity * 0.45F : opacity
    return EmitStyledPlain(frame, shape, fontSize, lx, baseY, col, op, xform,
      node.TextStrokeWidth.PxValue, node.TextStrokeColor, node.TextShadows, node.TextDecoration, ref complete)
  }
  private func RichLineX(
    frame SceneFrame, node Node, lineW float32, layout TextLayout, i int32, n int32,
    cx float32, cw float32, useFade bool, baseClip int32, fadeClip int32) float32 {
    ApplyLineFade(frame, useFade, lineW, cw, layout.Clamped, i == n - 1, baseClip, fadeClip)
    return cx + TextLayouts.lineOffset(node, lineW, layout.Lines[i].RightToLeft, cw)
  }

  private func EmitText(
    frame SceneFrame, node Node, opacity float32, xform int32,
    ref complete bool, baseClip int32 = -1, fadeClip int32 = -1) bool {
    if opacity <= 0.0F { return true }
    let cx = BoxGeometry.ContentLeft(node)
    let cy = BoxGeometry.ContentTop(node)
    let cw = BoxGeometry.ContentWidth(node)
    let layout = RequestTextLayout(node, cw)
    let useFade = fadeClip >= 0 && baseClip >= 0
    if let rich = layout.Rich {
      var bgY = cy
      let n = rich.Lines.Count
      for i in 0 ... n {
        let l = rich.Lines[i]
        let lx = RichLineX(frame, node, l.Width, layout, i, n, cx, cw, useFade, baseClip, fadeClip)
        EmitRunBackgrounds(frame, l.Runs, lx, bgY, l.Height, opacity, xform)
        bgY += l.Height
      }
      if useFade { frame.SetActiveClipChain(baseClip) }
    }
    if node.Selectable && node.Anchor != node.Caret {
      let sel = TextRange(Math.Min(node.Anchor, node.Caret), Math.Abs(node.Caret - node.Anchor))
      EmitTextRangeRects(frame, node, sel, false, opacity, xform)
    }
    if node.Focused && node.FocusVisible && node.FocusedTextLink >= 0 {
      if let links = node.TextLinks && node.FocusedTextLink < links.Length {
        EmitTextRangeRects(frame, node, links[node.FocusedTextLink].Range, true, opacity, xform)
      }
    }
    if let rich = layout.Rich {
      var ly = cy
      let n = rich.Lines.Count
      for i in 0 ... n {
        let l = rich.Lines[i]
        let lx = RichLineX(frame, node, l.Width, layout, i, n, cx, cw, useFade, baseClip, fadeClip)
        let baseY = node.SvgAlphabeticBaseline ? ly : LineBaseline(ly, l.Height, l.Ascent, l.Descent)
        if !EmitRichRuns(frame, l.Runs, lx, baseY, opacity, xform, ref complete) { return false }
        ly += l.Height
      }
      return true
    }
    let lh = TextLayouts.resolvedLineHeight(node)
    let n = layout.Lines.Count
    for i in 0 ... n {
      let l = layout.Lines[i]
      guard let shape = l.Shape else { continue }
      ApplyLineFade(frame, useFade, l.Width, cw, layout.Clamped, i == n - 1, baseClip, fadeClip)
      let top = cy + float32(i) * lh
      let baseY = node.SvgAlphabeticBaseline ? top : LineBaseline(top, lh, layout.Ascent, layout.Descent)
      let lx = cx + TextLayouts.lineOffset(node, l, cw)
      if !EmitNodePlain(frame, node, shape, layout.FontSize, lx, baseY, opacity, xform,
          false, ref complete) { return false }
    }
    return true
  }

  private func AddDecorations(
    frame SceneFrame, deco TextDecoration, left float32, right float32,
    baseY float32, asc float32, desc float32, color uint32, xform int32) {
    if deco == TextDecoration.None || !Single.IsFinite(left) || !Single.IsFinite(right)
      || !Single.IsFinite(baseY) || !Single.IsFinite(asc) || !Single.IsFinite(desc) { return }
    let minX = MathF.Min(left, right)
    let w = MathF.Max(left, right) - minX
    let mh = desc - asc
    if !Single.IsFinite(w) || w <= 0.0F || !Single.IsFinite(mh) || mh <= 0.0F { return }
    let rawT = mh * 0.06F
    if !Single.IsFinite(rawT) { return }
    let t = MathF.Max(1.0F, rawT)
    let bits = int32(deco)
    if (bits & int32(TextDecoration.Underline)) != 0 {
      let off = desc * 0.45F
      if !Single.IsFinite(off) { return }
      AddUnderline(frame, minX, baseY + MathF.Max(t, off), w, t, color, 0u, xform)
    }
    if (bits & int32(TextDecoration.LineThrough)) != 0 {
      AddUnderline(frame, minX, baseY + (asc + desc) * 0.5F - t * 0.5F, w, t, color, 1u, xform)
    }
  }

  private func AddUnderline(
    frame SceneFrame, x float32, y float32, w float32, t float32,
    color uint32, mode uint32, xform int32) {
    if !Single.IsFinite(x) || !Single.IsFinite(y) || !Single.IsFinite(w) || !Single.IsFinite(t)
      || w <= 0.0F || t <= 0.0F { return }
    frame.AddUnderline(UnderlineRecord{
      Bounds: ConservativeBounds{ X: x, Y: y, Width: w, Height: t },
      Thickness: t, Color: color, Mode: mode, TransformIndex: xform,
    })
  }

  private func HasVisibleGlyph(run ShapedRun) bool {
    for g in run.Glyphs { if g != 0u { return true } }
    return false
  }

  private func HasVisibleGlyphs(shape ShapedText) bool {
    for r in shape.Runs { if HasVisibleGlyph(r) { return true } }
    return false
  }

  private func EmitEntry(
    frame SceneFrame, node Node, opacity float32, xform int32, ref complete bool) bool {
    if opacity <= 0.0F { return true }
    let bufShape = entryMetrics.BufferShape(node)
    let empty = node.Buffer == ""
    let paint = (empty ? entryMetrics.PlaceholderShape(node) : bufShape) ?? bufShape
    let lh = bufShape.Descent - bufShape.Ascent
    let top = BoxGeometry.ContentTop(node) + (BoxGeometry.ContentHeight(node) - lh) * 0.5F
    let caretOx = entryMetrics.EntryOriginX(node, bufShape)
    let ox = empty ? BoxGeometry.ContentLeft(node) + entryMetrics.EntryOffset(node, paint) : caretOx
    let clipBounds = ContentBounds(node)
    let clipped = !clipBounds.IsEmpty
    if clipped {
      frame.AddRectClipBegin(RectClipRecord{ Bounds: clipBounds, TransformIndex: xform, ParentIndex: -1 })
    }
    if node.Focused && !empty && node.Caret != node.Anchor && node.SelectionColor.A > uint8(0) {
      AddSelectionBoxes(frame, entryMetrics.SelectionRects(node), ox, top, lh,
        node.SelectionColor, opacity, xform)
    }
    let ok = EmitNodePlain(frame, node, paint, TextLayouts.fontSize(node), ox,
      top - bufShape.Ascent, opacity, xform, empty, ref complete)
    if ok && node.Focused && BlinkVisible(node.BlinkT) {
      AddSolid(frame, ConservativeBounds{
        X: caretOx + entryMetrics.CaretX(node, node.Caret), Y: top, Width: 1.5F, Height: lh,
      }, node.EntryCaretColor, opacity, xform)
    }
    if clipped {
      frame.AddRectClipEnd(RectClipRecord{ Bounds: clipBounds, TransformIndex: xform, ParentIndex: -1 })
    }
    return ok
  }

  internal func EmitEditorLineNumbers(
    frame SceneFrame, node Node, opacity float32, xform int32, viewportTransformIndex int32) bool {
    activeNodeSegments = nil
    if !node.EditorShowLineNumbers || node.EditorLineNumberColor.A == uint8(0) || opacity <= 0.0F {
      return true
    }
    if node.EditorState == nil { return false }
    let layout = TextEditorLayouts.For(node, BoxGeometry.ContentWidth(node), BoxGeometry.ContentHeight(node))
    let cache = GetNodeSegmentCache(node, true)
    cache.BeginBuild()
    activeNodeSegments = cache
    activeSegmentReuse = true
    try {
      let b = ConservativeBounds{
        X: BoxGeometry.ContentLeft(node), Y: BoxGeometry.ContentTop(node),
        Width: MathF.Min(layout.GutterWidth, layout.ViewportWidth),
        Height: BoxGeometry.ViewportHeight(node),
      }
      if b.IsEmpty { return true }
      let clip = RectClipRecord{ Bounds: b, TransformIndex: viewportTransformIndex, ParentIndex: -1 }
      frame.AddRectClipBegin(clip)
      var ok = true
      let fs = TextLayouts.fontSize(node)
      for l in layout.Lines {
        guard let num = l.LineNumberShape else { continue }
        let x = b.X + layout.GutterWidth - fs * 0.5F - num.Width
        let baseY = LineBaseline(b.Y + l.Top, l.Height, l.Ascent, l.Descent)
        if !EmitShapeWithStyle(frame, num, fs, x, baseY, node.EditorLineNumberColor,
            opacity, xform, 0.0F, Color.Transparent, nil) {
          ok = false
          break
        }
      }
      frame.AddRectClipEnd(clip)
      return ok
    } finally { activeNodeSegments = nil }
  }

  private func EmitEditorContent(
    frame SceneFrame, node Node, opacity float32, xform int32, vXform int32) bool {
    guard let st = node.EditorState else { return false }
    if opacity <= 0.0F { return true }
    let w = BoxGeometry.ContentWidth(node)
    let layout = TextEditorLayouts.For(node, w, BoxGeometry.ContentHeight(node))
    let ctrl = st.Controller
    let cx = BoxGeometry.ContentLeft(node)
    let cy = BoxGeometry.ContentTop(node)
    let activeLine = TextEditorLayouts.LineForPosition(layout, ctrl.Selection.Active)
    let ph = st.Document.Length == 0 && ctrl.Composition == nil ? st.Placeholder(node) : nil
    let selS = Math.Min(ctrl.Selection.Anchor.Offset, ctrl.Selection.Active.Offset)
    let selE = Math.Max(ctrl.Selection.Anchor.Offset, ctrl.Selection.Active.Offset)
    var dummy = true
    var ok = true
    for l in layout.Lines {
      let ly = cy + l.Top
      let lx = cx + TextEditorLayouts.editorLineOffset(node, l, w)
      if let cur = activeLine && ctrl.IsFocused && cur == l && node.EditorCurrentLineColor.A > uint8(0) {
        AddSolid(frame, ConservativeBounds{
          X: cx + layout.GutterWidth, Y: ly, Width: layout.TextWidth, Height: l.Height,
        }, node.EditorCurrentLineColor, opacity, vXform)
      }
      if l.Runs.Count != 0 { EmitRunBackgrounds(frame, l.Runs, lx, ly, l.Height, opacity, xform) }
      if ctrl.IsFocused && selS != selE && l.SourceEnd >= selS && l.SourceStart <= selE {
        let ls = Math.Max(0, TextEditorLayouts.DisplayOffsetForSource(
          l.Paragraph, selS, TextAffinity.Downstream) - l.DisplayStart)
        let le = Math.Min(l.DisplayLength, TextEditorLayouts.DisplayOffsetForSource(
          l.Paragraph, selE, TextAffinity.Upstream) - l.DisplayStart)
        if le > ls {
          AddSelectionBoxes(frame, TextEditorLayouts.SelectionRects(l, ls, le),
            lx, ly, l.Height, node.SelectionColor, opacity, xform)
        }
      }
      if ctrl.IsFocused {
        if let comp = ctrl.Composition
          && TextEditorLayouts.CompositionDisplayRange(l, comp, out var cs, out var ce) && ce > cs {
          AddSelectionBoxes(frame, TextEditorLayouts.SelectionRects(l, cs, ce),
            lx, ly, l.Height, node.SelectionColor, opacity, xform)
        }
      }
      guard let shape = l.Shape, let bs = l.Paragraph.BaseStyle else { continue }
      let baseY = LineBaseline(ly, l.Height, l.Ascent, l.Descent)
      if l.Runs.Count != 0 {
        if !EmitRichRuns(frame, l.Runs, lx, baseY, opacity, xform, ref dummy) {
          ok = false
          break
        }
      } else if !EmitStyledPlain(frame, shape, bs.FontSize, lx, baseY, bs.Color, opacity, xform,
          bs.StrokeWidth, bs.StrokeColor, bs.Shadows, bs.Decoration, ref dummy) {
        ok = false
        break
      }
    }
    if ok {
      if let v = ph {
        let l0 = layout.Lines[0]
        let lx = cx + layout.GutterWidth +
          TextLayouts.lineOffset(node, v.Width, v.RightToLeft, layout.ParagraphWidth)
        let baseY = LineBaseline(cy + l0.Top, l0.Height, v.Ascent, v.Descent)
        ok = EmitNodePlain(frame, node, v, TextLayouts.fontSize(node), lx, baseY,
          opacity, xform, true, ref dummy)
      }
    }
    if ok && ctrl.IsFocused && BlinkVisible(node.BlinkT) {
      let c = if let comp = ctrl.Composition { TextEditorLayouts.CompositionCaretRect(node, comp, false) }
        else { TextEditorLayouts.CaretRect(node, ctrl.Selection.Active, false) }
      AddSolid(frame, ConservativeBounds{ X: node.Rect.X + c.X, Y: node.Rect.Y + c.Y, Width: c.W, Height: c.H },
        node.EditorCaretColor, opacity, xform)
    }
    return ok
  }
}
