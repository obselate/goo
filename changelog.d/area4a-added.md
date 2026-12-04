## Added

- Add convenience constructors and `FromPath` overloads on `FontSource` with default weight and italic values.
- Add `TextRange.End`, `TextStyleRange(start, length, style)`, `TextStyleSpan(key, start, length, style)`, implicit `int32` to `TextPosition` conversion, default `TextPosition.Affinity`, default `TextSpan.Style`, and `RichTextFragment.Empty`, `RichTextFragment(text)`, and `RichTextFragment.ToStyleRanges()`.
- Add `NativeMenuShortcut(key, modifiers)`, `NativeMenuShortcut.Primary(key, shift, alt)`, `NativeMenuItem(id, text, shortcut, enabled, isChecked)`, `NativeMenuItem.CreateSeparator()`, `NativeMenuItem.Submenu(id, text, items...)`, `MessageBoxButton(id, text, isDefault, isCancel)`, and `Application.AcquireSingleInstance(timeoutMs)`.
