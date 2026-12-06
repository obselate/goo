package Goo

internal func isInteractiveContent(node Node) bool -> node.OnClick != nil || node.Focusable

internal func resolvedHitTestSelf(b Blob, focusable bool, entries StyleEntries?,
  hover StyleEntries?, active StyleEntries?) bool{
    if b.HasAuthoredHitTestSelf { return b.AuthoredHitTestSelf }
    if b.Kind == BlobKind.Container && cast[Container](b).DragsWindow { return true }
    if b.Kind == BlobKind.Button || b.Kind == BlobKind.TextEntry || b.Kind == BlobKind.TextEditor { return true }
    if focusable { return true }
    if b.OnClick != nil { return true }
    if b.OnPointerDown != nil { return true }
    if b.OnPointerMove != nil { return true }
    if b.OnPointerUp != nil { return true }
    if b.OnPointerCancel != nil { return true }
    if b.OnPointerDrag != nil { return true }
    if b.OnPointerEnter != nil { return true }
    if b.OnPointerLeave != nil { return true }
    if b.OnWheel != nil { return true }
    if b.HasSparseInputState && DragDropMetadata.HasBlobBindings(b) { return true }
    if b.HasSparseInputState && GestureMetadata.Get(b) != nil { return true }
    if hover != nil { return true }
    if active != nil { return true }
    return inputStyleRequiresHitTest(entries, b.Kind == BlobKind.Virtual)
  }

internal func inputStyleRequiresHitTest(entries StyleEntries?, defaultScroll bool = false) bool {
  var cursor = Cursor.Default
  var overflowX = defaultScroll ? Overflow.Scroll : Overflow.Visible
  var overflowY = defaultScroll ? Overflow.Scroll : Overflow.Visible
  guard let values = entries else { return defaultScroll }
  let mask = values.FieldMask
  if !styleMaskHas(mask, StyleField.Cursor)
    && !styleMaskHas(mask, StyleField.OverflowX)
    && !styleMaskHas(mask, StyleField.OverflowY) { return defaultScroll }
  var entriesCursor = values.Cursor()
  while entriesCursor.MoveNext() {
    let entry = entriesCursor.Current
    switch entry.Field {
      case StyleField.Cursor { cursor = Cursor(int32(entry.A)) }
      case StyleField.OverflowX { overflowX = Overflow(int32(entry.A)) }
      case StyleField.OverflowY { overflowY = Overflow(int32(entry.A)) }
      case _ { }
    }
  }
  return cursor != Cursor.Default || overflowX == Overflow.Scroll || overflowY == Overflow.Scroll
}
