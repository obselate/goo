## Added

- Support cross-element pointer drag, gap-start drag, `Shift+Click`, `Primary+A`, and `Primary+C` selection across `Selectable` `Text` elements within a scroll or focus region, formatting horizontal `Row` cells with tabs and stacked blocks with newlines while skipping non-selectable markers.
- Add `WindowFocus.SelectedText` to read the active unmasked selection from a focused `TextEntry`, `TextEditor`, or single/multi-node `Selectable` `Text` range.
- Clip cross-element `Selectable` `Text` hit-testing against scrollable ancestors, suppress ancestor `OnClick` activation after a selection drag, and retain active selection rows in `Virtual`.
