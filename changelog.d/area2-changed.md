## Changed

- Replace ten `ConditionalWeakTable` side tables across pointer scrollbars, drag-and-drop, scroll topology, accessibility button names, and window titlebar callbacks with direct node and input state fields.
- Switch `AccessibilityNodeData` to a value struct with unboxed equality, replace `AccessibilityManager` hash-set tracking with node epochs, and compute accessibility clip and window bounds top-down in `O(1)` per node.
- Add `O(1)` ASCII cursor stepping, scratch-buffer `UnicodeGraphemes` cluster helpers, and single-line `TextSelectionRanges.Word(TextDocument, offset)` scanning in `TextEditorController`.
- Share stateless `TextMetrics.Shared` across text input hit-testing and enforce `TextDocument.HistoryLimit` when committing grouped undo operations.
