package Goo

import System

internal class TextGeometryQueries {
  shared {
    internal func Prepare(n Node) {
      if n.Kind == NodeKind.Text {
        let _ = TextLayouts.For(n, BoxGeometry.ContentWidth(n))
      } else if n.Kind == NodeKind.Entry {
        var rect Rect
        entryCaretRect(n, TextPosition{ Offset: 0, Affinity: TextAffinity.Downstream }, out rect)
      } else if n.Kind == NodeKind.Editor {
        TextEditorLayouts.PrepareCurrentGeometry(n)
      }
    }

    internal func PositionAt(n Node, point Point, space TextCoordinateSpace,
      out position TextPosition) bool {
      position = TextPosition{}
      guard let local = toElementPoint(n, point, space) else { return false }
      return switch n.Kind {
        case NodeKind.Text: staticPositionAt(n, local, out position)
        case NodeKind.Entry: entryPositionAt(n, local, out position)
        case NodeKind.Editor: TextEditorLayouts.TryHitTestForGeometry(n, float32(local.X), float32(local.Y), out position)
        default: false
      }
    }

    internal func CaretRect(n Node, position TextPosition, space TextCoordinateSpace,
      out rect ElementRect) bool {
      rect = ElementRect{}
      if !validSpace(space) || !validAffinity(position.Affinity) { return false }
      var local Rect
      let found = switch n.Kind {
        case NodeKind.Text: staticCaretRect(n, position, out local)
        case NodeKind.Entry: entryCaretRect(n, position, out local)
        case NodeKind.Editor: TextEditorLayouts.TryCaretRectForGeometry(n, position, out local)
        default: false
      }
      return found && convertRect(n, local, space, out rect)
    }

    internal func CopyRangeRects(n Node, textRange TextRange, space TextCoordinateSpace,
      destination Span[ElementRect], out required int32) bool {
      required = 0
      if !validSpace(space) || textRange.Start < 0 || textRange.Length < 0 { return false }
      if space == TextCoordinateSpace.Window && !windowMappingValid(n) { return false }
      return switch n.Kind {
        case NodeKind.Text: copyStaticRange(n, textRange, space, destination, out required)
        case NodeKind.Entry: copyEntryRange(n, textRange, space, destination, out required)
        case NodeKind.Editor: copyEditorRange(n, textRange, space, destination, out required)
        default: false
      }
    }

    private func currentStaticLayout(n Node) TextLayout? {
      if let current = TextLayouts.CurrentForGeometry(n) { return current }
      if n.TextLayout == nil { return nil }
      return TextLayouts.For(n, BoxGeometry.ContentWidth(n, true))
    }

    private func staticLineBounds(n Node, layout TextLayout, index int32,
      out lineY float32, out lineHeight float32) {
      if let rich = layout.Rich {
        var top = 0.0F
        for i in 0 ... index { top = top + rich.Lines[i].Height }
        lineY = top
        lineHeight = rich.Lines[index].Height
        return
      }
      lineHeight = TextLayouts.resolvedLineHeight(n)
      lineY = float32(index) * lineHeight
    }

    private func staticLineAtY(n Node, layout TextLayout, relY float32) int32 {
      if let rich = layout.Rich {
        var y = 0.0F
        for i in 0 ... rich.Lines.Count {
          let h = rich.Lines[i].Height
          if relY < y + h || i + 1 == rich.Lines.Count { return i }
          y = y + h
        }
        return rich.Lines.Count - 1
      }
      let lineHeight = TextLayouts.resolvedLineHeight(n)
      if lineHeight <= 0.0F { return -1 }
      return Math.Clamp(int32(relY / lineHeight), 0, layout.Lines.Count - 1)
    }

    private func staticPositionAt(n Node, local Point, out position TextPosition) bool {
      position = TextPosition{}
      guard let layout = currentStaticLayout(n) else { return false }
      if layout.Lines.Count == 0 { return false }
      let contentX = BoxGeometry.ContentLeft(n) - n.Rect.X
      let contentY = BoxGeometry.ContentTop(n) - n.Rect.Y
      let index = staticLineAtY(n, layout, float32(local.Y) - contentY)
      if index < 0 { return false }
      let line = layout.Lines[index]
      let x = float32(local.X) - contentX - TextLayouts.lineOffset(n, line, BoxGeometry.ContentWidth(n))
      var hit TextHit
      if let shape = line.Shape {
        hit = shape.HitTest(x)
      } else if let rich = layout.Rich {
        let rLine = rich.Lines[index]
        if rLine.Runs.Count == 0 {
          position = TextPosition{ Offset: line.DisplayStart, Affinity: TextAffinity.Downstream }
          return true
        }
        var nearest = TextHit{}
        var nearestDistance = Single.MaxValue
        for run in rLine.Runs {
          guard let runShape = run.Shape else { continue }
          let localRunX = x - run.X
          let clamped = Math.Clamp(localRunX, 0.0F, runShape.Width)
          let distance = MathF.Abs(localRunX - clamped)
          let runHit = runShape.HitTest(clamped)
          if distance < nearestDistance {
            nearestDistance = distance
            nearest = TextHit{ Index: run.DisplayStart - line.DisplayStart + runHit.Index, Affinity: runHit.Affinity }
          }
          if distance == 0.0F { break }
        }
        hit = nearest
      } else {
        return false
      }
      if line.VisibleEnd < line.DisplayEnd && hit.Index >= line.VisibleEnd - line.DisplayStart {
        position = TextPosition{ Offset: line.VisibleEnd, Affinity: TextAffinity.Upstream }
        return true
      }
      let display = line.DisplayStart + hit.Index
      position = TextPosition{ Offset: display > line.VisibleEnd ? line.VisibleEnd : display, Affinity: TextAffinity(hit.Affinity) }
      return true
    }

    private func entryPositionAt(n Node, local Point, out position TextPosition) bool {
      position = TextPosition{}
      guard let shape = cachedEntryShape(n) else { return false }
      let contentX = BoxGeometry.ContentLeft(n) - n.Rect.X
      let hit = shape.HitTest(float32(local.X) - contentX - entryOffset(n, shape) + n.EditScrollX)
      position = TextPosition{ Offset: entrySourceOffset(n.EntryShape!!, hit.Index), Affinity: TextAffinity(hit.Affinity) }
      return true
    }

    private func staticCaretRect(n Node, position TextPosition, out rect Rect) bool {
      rect = Rect{}
      if position.Offset < 0 || position.Offset > n.Content.Length { return false }
      guard let layout = currentStaticLayout(n) else { return false }
      var display = position.Offset
      if display > 0 && display < n.Content.Length && n.Content[display] == 10 && n.Content[display - 1] == 13 {
        display = display - 1
      }
      let lineIndex = staticLineForDisplay(layout, display, position.Affinity)
      if lineIndex < 0 { return false }
      let line = layout.Lines[lineIndex]
      if display > line.VisibleEnd { return false }
      let localIndex = display - line.DisplayStart
      if localIndex < 0 || localIndex > line.Content.Length { return false }
      var caretX = 0.0F
      var foundCaret = false
      if let shape = line.Shape {
        caretX = shape.CaretX(localIndex, int32(position.Affinity))
        foundCaret = true
      } else if let rich = layout.Rich {
        let rLine = rich.Lines[lineIndex]
        if line.Content.Length == 0 {
          foundCaret = true
        } else {
          for run in rLine.Runs {
            let runEnd = run.DisplayStart + run.DisplayLength
            if display < run.DisplayStart || display > runEnd { continue }
            guard let runShape = run.Shape else { continue }
            caretX = run.X + runShape.CaretX(display - run.DisplayStart, int32(position.Affinity))
            foundCaret = true
            break
          }
        }
      }
      if !foundCaret { return false }
      let contentX = BoxGeometry.ContentLeft(n) - n.Rect.X
      let contentY = BoxGeometry.ContentTop(n) - n.Rect.Y
      staticLineBounds(n, layout, lineIndex, out var lineRelY, out var height)
      rect = Rect{
        X: contentX + TextLayouts.lineOffset(n, line, BoxGeometry.ContentWidth(n)) + caretX,
        Y: contentY + lineRelY, W: 1.5F, H: height,
      }
      return true
    }

    private func entryCaretRect(n Node, position TextPosition, out rect Rect) bool {
      rect = Rect{}
      if position.Offset < 0 || position.Offset > n.Buffer.Length { return false }
      guard let shape = cachedEntryShape(n) else { return false }
      let contentHeight = BoxGeometry.ContentHeight(n)
      let height = shape.Descent - shape.Ascent
      let top = BoxGeometry.ContentTop(n) - n.Rect.Y + (contentHeight - height) * 0.5F
      rect = Rect{
        X: BoxGeometry.ContentLeft(n) - n.Rect.X + entryOffset(n, shape) - n.EditScrollX
          + shape.CaretX(entryDisplayOffset(n.EntryShape!!, position.Offset, position.Affinity), int32(position.Affinity)),
        Y: top, W: 1.5F, H: height,
      }
      return true
    }

    private func copyShapeSelectionRects(n Node, shape ShapedText, start int32, end int32,
      baseX float32, baseY float32, height float32, space TextCoordinateSpace,
      values Span[float32], destination Span[ElementRect], ref required int32) bool {
      let rectCount = shape.SelectionRectCount(start, end)
      var rectOffset int32 = 0
      while rectOffset < rectCount {
        let copied = shape.CopySelectionRects(start, end, rectOffset, values)
        let appended = appendSelectionRects(n, values, copied, baseX, baseY, height, space, destination, required)
        if appended < 0 {
          required = 0
          return false
        }
        required = required + appended
        if copied == 0 { break }
        rectOffset = rectOffset + copied / 2
      }
      return true
    }

    private func copyStaticRange(n Node, textRange TextRange, space TextCoordinateSpace,
      destination Span[ElementRect], out required int32) bool {
      required = 0
      if !validRange(textRange, n.Content.Length) { return false }
      guard let layout = currentStaticLayout(n) else { return false }
      let start = textRange.Start
      let end = textRange.Start + textRange.Length
      let contentX = BoxGeometry.ContentLeft(n) - n.Rect.X
      let contentY = BoxGeometry.ContentTop(n) - n.Rect.Y
      let values = stackalloc[64]float32
      let contentWidth = BoxGeometry.ContentWidth(n)
      for i in 0 ... layout.Lines.Count {
        let line = layout.Lines[i]
        if end <= line.DisplayStart || start >= line.VisibleEnd { continue }
        let lineStart = start > line.DisplayStart ? start : line.DisplayStart
        var lineEnd = end < line.VisibleEnd ? end : line.VisibleEnd
        if lineEnd > line.DisplayStart + line.Content.Length { lineEnd = line.DisplayStart + line.Content.Length }
        if lineEnd <= lineStart { continue }
        staticLineBounds(n, layout, i, out var lineRelY, out var height)
        let lineOriginX = contentX + TextLayouts.lineOffset(n, line, contentWidth)
        if let shape = line.Shape {
          if !copyShapeSelectionRects(n, shape, lineStart - line.DisplayStart, lineEnd - line.DisplayStart,
            lineOriginX, contentY + lineRelY, height, space, values, destination, &required) { return false }
        } else if let rich = layout.Rich {
          for run in rich.Lines[i].Runs {
            guard let runShape = run.Shape else { continue }
            let runEnd = run.DisplayStart + run.DisplayLength
            let selStart = lineStart > run.DisplayStart ? lineStart : run.DisplayStart
            let selEnd = lineEnd < runEnd ? lineEnd : runEnd
            if selEnd <= selStart { continue }
            if !copyShapeSelectionRects(n, runShape, selStart - run.DisplayStart, selEnd - run.DisplayStart,
              lineOriginX + run.X, contentY + lineRelY, height, space, values, destination, &required) { return false }
          }
        }
      }
      return true
    }

    private func copyEntryRange(n Node, textRange TextRange, space TextCoordinateSpace,
      destination Span[ElementRect], out required int32) bool {
      required = 0
      if !validRange(textRange, n.Buffer.Length) { return false }
      guard let shape = cachedEntryShape(n) else { return false }
      let contentHeight = BoxGeometry.ContentHeight(n)
      let height = shape.Descent - shape.Ascent
      let top = BoxGeometry.ContentTop(n) - n.Rect.Y + (contentHeight - height) * 0.5F
      let x = BoxGeometry.ContentLeft(n) - n.Rect.X + entryOffset(n, shape) - n.EditScrollX
      let start = entryDisplayOffset(n.EntryShape!!, textRange.Start, TextAffinity.Downstream)
      let end = entryDisplayOffset(n.EntryShape!!, textRange.Start + textRange.Length, TextAffinity.Upstream)
      let values = stackalloc[64]float32
      return copyShapeSelectionRects(n, shape, start, end, x, top, height, space, values, destination, &required)
    }

    private func copyEditorRange(n Node, textRange TextRange, space TextCoordinateSpace,
      destination Span[ElementRect], out required int32) bool {
      required = 0
      guard let state = n.EditorState else { return false }
      if !validRange(textRange, state.Document.Length) { return false }
      guard let layout = TextEditorLayouts.CurrentForGeometry(n) else { return false }
      let start = textRange.Start
      let end = textRange.Start + textRange.Length
      let contentX = BoxGeometry.ContentLeft(n) - n.Rect.X
      let contentY = BoxGeometry.ContentTop(n) - n.Rect.Y
      let scroll = TextEditorLayouts.ScrollPoint(n)
      let values = stackalloc[64]float32
      for i in 0 ... layout.Lines.Count {
        let line = layout.Lines[i]
        if end <= line.SourceStart || start >= line.SourceEnd || line.Shape == nil { continue }
        let lineStart = start > line.SourceStart ? start : line.SourceStart
        let lineEnd = end < line.SourceEnd ? end : line.SourceEnd
        if lineEnd <= lineStart { continue }
        let displayStart = TextEditorLayouts.DisplayOffsetForSource(line.Paragraph, lineStart, TextAffinity.Downstream) - line.DisplayStart
        let displayEnd = TextEditorLayouts.DisplayOffsetForSource(line.Paragraph, lineEnd, TextAffinity.Upstream) - line.DisplayStart
        let x = contentX + TextEditorLayouts.editorLineOffset(n, line, BoxGeometry.ContentWidth(n)) - scroll.X
        var rectOffset int32 = 0
        var rectCount int32 = 0
        while rectOffset < rectCount || rectOffset == 0 {
          let copied = TextEditorLayouts.CopySelectionRectsForGeometry(line, displayStart, displayEnd, rectOffset, values, out rectCount)
          let appended = appendSelectionRects(n, values, copied, x, contentY + line.Top - scroll.Y, line.Height, space, destination, required)
          if appended < 0 {
            required = 0
            return false
          }
          required = required + appended
          if copied == 0 { break }
          rectOffset = rectOffset + copied / 2
        }
      }
      return true
    }

    private func toElementPoint(n Node, point Point, space TextCoordinateSpace) Point? {
      if !validSpace(space) || !motionFinite(point.X) || !motionFinite(point.Y) { return nil }
      if space == TextCoordinateSpace.Element { return point }
      if space == TextCoordinateSpace.Content {
        return Point{
          X: point.X + float64(BoxGeometry.ContentLeft(n) - n.Rect.X - textScrollX(n)),
          Y: point.Y + float64(BoxGeometry.ContentTop(n) - n.Rect.Y - textScrollY(n)),
        }
      }
      let mapped = TransformGeometry.WindowToNode(n, float32(point.X), float32(point.Y))
      return mapped.Valid ? Point{ X: float64(mapped.X - n.Rect.X), Y: float64(mapped.Y - n.Rect.Y) } : nil
    }

    private func convertRect(n Node, raw Rect, space TextCoordinateSpace, out rect ElementRect) bool {
      rect = ElementRect{}
      if space == TextCoordinateSpace.Element {
        rect = ElementRect{ X: float64(raw.X), Y: float64(raw.Y), Width: float64(raw.W), Height: float64(raw.H) }
        return true
      }
      if space == TextCoordinateSpace.Content {
        rect = ElementRect{
          X: float64(raw.X - (BoxGeometry.ContentLeft(n) - n.Rect.X) + textScrollX(n)),
          Y: float64(raw.Y - (BoxGeometry.ContentTop(n) - n.Rect.Y) + textScrollY(n)),
          Width: float64(raw.W), Height: float64(raw.H),
        }
        return true
      }
      return tryNodeWindowBounds(n, n.Rect.X + raw.X, n.Rect.Y + raw.Y, raw.W, raw.H, out rect)
    }

    private func appendSelectionRects(n Node, values Span[float32], copied int32,
      baseX float32, baseY float32, height float32, space TextCoordinateSpace,
      destination Span[ElementRect], offset int32) int32 {
      var value int32 = 0
      while value + 1 < copied {
        let raw = Rect{ X: baseX + values[value], Y: baseY, W: values[value + 1] - values[value], H: height }
        var converted ElementRect
        if !convertRect(n, raw, space, out converted) { return -1 }
        let idx = offset + value / 2
        if idx < destination.Length { destination[idx] = converted }
        value = value + 2
      }
      return value / 2
    }

    private func staticLineForDisplay(layout TextLayout, display int32, affinity TextAffinity) int32 {
      var fallback = -1
      for i in 0 ... layout.Lines.Count {
        let line = layout.Lines[i]
        if display < line.DisplayStart || display > line.DisplayEnd { continue }
        fallback = i
        if display > line.DisplayStart && display < line.DisplayEnd { return i }
        if display == line.DisplayStart && affinity == TextAffinity.Downstream { return i }
        if display == line.DisplayEnd && affinity == TextAffinity.Upstream { return i }
      }
      return fallback
    }

    private func cachedEntryShape(n Node) ShapedText? {
      guard let cached = n.EntryShape, let shape = cached.Shape else { return nil }
      return cached.Matches(n) ? shape : nil
    }

    private func entryOffset(n Node, shape ShapedText) float32 {
      let free = BoxGeometry.ContentWidth(n) - shape.Width
      if free <= 0.0F { return 0.0F }
      return switch n.TextAlign {
        case TextAlign.Center: free * 0.5F
        case TextAlign.Right: free
        case TextAlign.Start: shape.RightToLeft ? free : 0.0F
        case TextAlign.End: shape.RightToLeft ? 0.0F : free
        default: 0.0F
      }
    }

    private func textScrollX(n Node) float32 ->
      if n.Kind == NodeKind.Entry { n.EditScrollX }
      else if n.Kind == NodeKind.Editor { TextEditorLayouts.ScrollPoint(n).X }
      else { 0.0F }

    private func textScrollY(n Node) float32 ->
      if n.Kind == NodeKind.Editor { TextEditorLayouts.ScrollPoint(n).Y } else { 0.0F }

    private func validSpace(space TextCoordinateSpace) bool ->
      space == TextCoordinateSpace.Element || space == TextCoordinateSpace.Content || space == TextCoordinateSpace.Window

    private func validAffinity(value TextAffinity) bool ->
      value == TextAffinity.Upstream || value == TextAffinity.Downstream

    private func validRange(value TextRange, length int32) bool ->
      value.Start >= 0 && value.Start <= length && value.Length >= 0 && value.Length <= length - value.Start

    private func windowMappingValid(n Node) bool -> TransformGeometry.NodeToWindow(n, n.Rect.X, n.Rect.Y).Valid
  }
}
