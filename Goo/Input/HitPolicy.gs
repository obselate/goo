package Goo

internal func isInteractiveContent(node Node) bool -> node.HasClickHandler || node.Focusable

internal func resolvedHitTestSelf(b Blob, focusable bool, entries StyleEntries?,
  hover StyleEntries?, active StyleEntries?) bool{
    guard let el = b as Element? else { return focusable }
    if el.HasAuthoredHitTestSelf { return el.AuthoredHitTestSelf }
    if b.Kind == BlobKind.Container && (el.Rare?.ContainerDragsWindow ?? false) { return true }
    if b.Kind == BlobKind.Button || b.Kind == BlobKind.TextEntry || b.Kind == BlobKind.TextEditor { return true }
    if focusable { return true }
    if el.OnClick != nil || el.OnClickAsync != nil { return true }
    if el.OnPointerDown != nil { return true }
    if el.OnPointerMove != nil { return true }
    if el.OnPointerUp != nil { return true }
    if el.OnPointerCancel != nil { return true }
    if el.OnPointerDrag != nil { return true }
    if el.OnPointerEnter != nil { return true }
    if el.OnPointerLeave != nil { return true }
    if el.OnWheel != nil { return true }
    if el.HasSparseInputState && DragDropMetadata.HasBlobBindings(b) { return true }
    if el.HasSparseInputState && GestureMetadata.Get(b) != nil { return true }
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
