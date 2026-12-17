## 0.34.0

### Highlights

- Replaced `Callback` and `Observable` with standard CLR delegates (`Action`, `Action<T>`, `Func<Task>`, `Func<T, bool>`), `State<T>`, `Cell.Observe<T>`, `Cell.ObserveCollection<T>`, stateless `View`, `Element.OnClickAsync`, `TextSpan.OnClickAsync`, and `Cell.Dispatch` / `Cell.DispatchAsync` for upward `Cell<TProps>` callbacks.
- Decoupled `Element` from `Style` and renamed `Element.BasedOn` to `Element.Style` while keeping `Style.BasedOn` and `Theme.BasedOn`.
- Added variadic `params Blob[]` and `[ParamCollection] ReadOnlySpan<Blob>` constructors on `Container`, `Row`, `Column`, `Portal`, and `Button`, plus `double` pixel constructors and `Horizontal` / `Vertical` helpers on `Edges` for ergonomic authoring across G#, C# 14 (including NativeAOT), F#, Visual Basic (`OptionStrict=On`), and PowerShell 7.6.
- Consolidated direct nullable, `bool`, `TimeSpan`, `IDisposable` scope, and standard `bool TryParse(..., out T)` APIs across `Application`, `Window`, `Window.Input`, `Window.Clipboard`, `Window.Metrics`, `PickedFile` streams, `DropTarget`, `Virtual.List`, `Text.Measure`, `ImageSource`, `Goo.Audio`, `Goo.Android`, and `Goo.Wasm`.
- Hardened `State<T>` and `Cell.Observe` multi-window reader lifetimes, build-time mutation guards, NativeAOT metadata preservation, and `Application.EndDispatcherSession` shutdown cancellation.

### Fixes

- Fixed continuous Vulkan present frames during static Windows window moves (#1119).
- Fixed Wayland frameless resize-border square shadow artifacts using transparent 1x1 `wp_viewport` strips (#1021).
- Updated documentation for `FontFamily` comma-separated fallback lookup, immutable `Scrollbar` reuse, coordinate spaces and offsets, C# `[STAThread]` Windows requirements for file drops and dialogs, and removed stale `Goo.Widgets` pins from Wasm verification scripts (#987).
- Fixed FNV-1a 64-bit offset basis typos in internal hash caches and updated bundled SDL 3.4.22 patch documentation.

See [docs/migration-0.34.md](../docs/migration-0.34.md) for the complete 0.33.x to 0.34.0 porting guide.
