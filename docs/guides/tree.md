## Add direct children

```gsharp
let rows = []Blob{Text("Second")}
let content = Container{
    Gap: 12.0,
    Text("First"),
    ...rows,
    Button{OnClick: () -> Save(), Text("Save")},
}
```

- `Member: value` sets a member. Bare children call `Add`. A spread enumerates its source once.
- Values, children and spreads run in source order. Apply reusable styles with `Style: cardStyle`.
- Keys retain identity across moves. Unkeyed children match only at the same absolute sibling index.
- Start with a member when mixing properties and children. Use `Text("Hello")` for plain text.
- `Container{...source}` projects members. Use `Container(){...rows,}` to enumerate only children.
- After a constructor or factory call, unmarked `key: value` calls `Add(key, value)`.
- `Children: existingList` and a spread read the list once. Later changes to the list do not reach the element.

`Blob` is the closed base type for all view nodes. `abstract class Element : Blob` carries layout, style, input, and accessibility properties, and concrete elements (`Container`, `Row`, `Column`, `Button`, `Text`, `TextEntry`, `TextEditor`, `Image`, `GpuSurface`, `Shape`, `Svg`, `Portal`, `Virtual`, `Sized`) are sealed. Use `Cell.Scope(() -> ...)` for inline reactive subtrees without defining a new `Cell` subclass.

Goo may keep the mounted result of a Blob it has already received and not read that Blob again. Returning the same Blob again does not refresh it.
Declarations can be changed while you build them and throw once Goo has received them.

## Respond to layout size

Prefer responsive flex layout (`Flex`, `MinWidth`, `MaxWidth`, `FlexWrap`) and responsive grid tracks (`Grid.AutoFit`, `Grid.AutoFill`) so layout adapts without rebuilding `Cell` trees. When custom vector drawing depends on bounds, use `Shape((p Painter, size LayoutSize) -> ...)`. When content depends on the available size, use [`Sized`](layout.md#size-dependent-layout). When app state must react to measured size, subscribe to `ElementHandle.MetricsChanged`.

## Compose and select text

```gsharp
Text("Plain ", TextSpan("styled", Style{FontWeight: 700, BackgroundColor: Color.Hex(0x283655)}), " text")
Text{Content: "Copy this text", Selectable: true}
TextEditor(controller){.Layers: layers}
```

- `Text` concatenates spans. Plain strings use inherited style. Each `TextSpan` with a `Style` adds one UTF-16 `TextStyleRange` (including optional inline `BackgroundColor`).
- `Content` and `StyleRanges` remain available for indexed styles.
- `Selectable` supports single-element and cross-element pointer drag selection (`window.Input.SelectedText`), word and line selection, Shift plus movement, Select All, and Copy. Off-viewport selected virtual rows are retained automatically during selection. It adds focus and accessibility selection, with no caret, editing, or IME.
- Set `Virtual.Source` before mounting. Without it, the mount throws `InvalidOperationException`. A `TextEditor` without a `Controller` makes its own. Editor layers must use the controller's document.
- Ellipsis text has automatic minimum width zero. An explicit `MinWidth` still wins.

## Present content above the normal tree

Use `Portal` for popups, menus, tooltips, and other content that must escape its
declaration-site clipping and transforms. Portal children remain logical children:
keyed reconciliation, Cell disposal, routed events, focus scopes, pointer capture,
and accessibility keep the same ownership path. Their layout and geometry instead
start at the logical window viewport, so `ElementHandle.BorderBox` supplies window
coordinates.

```gsharp
Portal{ZIndex: 20,
  Container{ Width: 240, Height: 160, BackgroundColor: Color.White },
}
```

Set `Anchor` for automatic placement from a mounted element's unrounded layout
geometry. Goo rounds the popup origin on the window's device grid.
`Placement` defaults to `BottomStart`:

```gsharp
let trigger = ElementHandle{}
Container{Handle: trigger, Width: 120, Height: 32}
Portal{Anchor: trigger, Placement: PortalPlacement.BottomStart,
  Container{Width: 240, Height: 160, BackgroundColor: Color.White},
}
```

Set `AnchorRect` to use part of the anchor in its local border-box coordinates.
Set `CollisionBounds` to limit placement to a rectangle in window logical coordinates:

```gsharp
Portal{Anchor: trigger,
  AnchorRect: ElementRect{X: 8, Y: 4, Width: 80, Height: 24},
  CollisionBounds: ElementRect{X: 12, Y: 12, Width: 776, Height: 576},
  Container{Width: 240, Height: 160},
}
```

Nil values use the whole anchor and viewport. Collision bounds also cap the Portal's
size. `Placement`, both properties and `HideWhenAnchorClipped` throw without `Anchor`.

Set `HideWhenAnchorClipped: true` to hide a popup when its anchor rectangle scrolls
fully outside its ancestor clips. It stays mounted and keeps keyboard focus, text
composition and edit state. It is not painted, hit-tested or visible to accessibility.
It shows again without rebuilding its content when the anchor returns.
The default is false.

Goo keeps the preferred side when the popup fits. Otherwise it flips if the opposite
side has more space. It then caps the main-axis size to the space between the anchor
edge and the collision edge, so the popup does not cover the anchor. The cross axis
shifts inside the collision bounds. `Start` and `End` on top and bottom placements
follow the Portal's resolved text direction. On left and right placements they mean
top and bottom. Use `Overflow.Scroll` when its content must remain reachable.
Padding on a transparent Portal can provide a gap that follows the popup when it
flips.

Anchoring changes only geometric placement. Logical ownership remains at the
declaration site. Goo observes layout, scrolling, transforms, content size, and
window resize directly, so consumers do not subscribe to handle metrics or rebuild
a Cell to keep placement current. A set anchor that is unmounted, hidden, from a
different Window, a descendant, or part of an anchor dependency cycle suppresses
the Portal until the relationship becomes valid. An unset `Anchor` retains ordinary
window-level Portal placement. Suppression does not dismiss or unmount the Portal.

With `Anchor` set, automatic border-box placement owns the Portal's window position,
including computed outer margin offsets. Authored `Left` and `Top` do not move it
past viewport containment. With `Anchor` unset, ordinary Portal positioning retains
the authored position and margins. Transforms and descendant overflow still use
normal rendering semantics and can extend beyond the contained placement box.

For a manually positioned point popup, use `ElementHandle.RawBorderBox` and
`Window.PixelScale` to retain the anchor's device-pixel phase. Use `BorderBox` for
painted bounds and hit testing.

Each Window owns one automatic overlay shared by all its Portals. It remains inside
that native window; Portal does not create a native child window. The normal tree
paints completely before the overlay. Direct Portal peers are ordered by `ZIndex`;
equal values keep declaration order.

Portal itself is not a pointer target. Input checks its children first and falls
through to the normal tree on an ordinary geometry hit-test miss, not according to
painted pixel alpha. Opacity zero therefore retains normal Goo hit-test behavior.
`Visibility.Hidden` and `Display.None` on a Portal or source ancestor suppress the
Portal. `Disabled` and focus-scope policies follow the logical tree, while source
opacity, overflow clipping, and transforms do not constrain presented geometry.

Portal children do not participate in their source container's flex or custom
layout and do not enlarge its scroll extent. Apply size, position, transform,
overflow, and paint styles to the Portal itself when the overlay needs those
semantics. Goo does not infer an anchor from the declaration parent.

Set `FocusScope: FocusScopeOptions(modal: true)` for a modal overlay. After its
first layout, `InitialFocus`, then `AutoFocus`, then the first tab stop that can take
focus gets it. An empty scope focuses the Portal. Closing restores eligible prior focus
unless `RestoreFocus` is false or focus has moved outside.

`OnDismiss` receives `PopupDismissReason.Escape` outside text composition and
`OutsideInteraction` on an outside press. Remove the Portal to close it.
`OnDismiss` alone opens a nonmodal focus scope. Nil `FocusScope` and `OnDismiss`
leave focus unchanged. `Scrim` paints a full-window layer behind the content.
A modal scope uses a transparent scrim when `Scrim` is nil and sets the
accessibility modal flag. Use `AccessibilityRole` and `AccessibilityName` on the Portal.

## Virtualize large collections

Use `Virtual.List(count, itemExtent, renderItem, axis)` for a one-dimensional list. `itemExtent` is one fixed size or a function of the item index. The `Key` of a row identifies it, so its state follows it when rows move. A row without a `Key` is identified by its index. For other layouts, write a `VirtualSource`.

`Virtual(source)` (`Virtual{Source: source}`) is a scrolling element that mounts only the items its `VirtualSource` places. Style scrollbars directly with `ScrollbarX` and `ScrollbarY` (`Scrollbar.Always`, `Scrollbar.Gutter`, `Scrollbar.Hidden`, or `Scrollbar{ Thickness: ..., ThumbColor: ..., ReserveSpace: ... }`).

A policy has two parts:

- `VirtualSource` carries the inputs of one build. `State(current)` returns the retained state with these inputs pending, or a new state.
- `VirtualState` is retained for each mounted element and implements `IDisposable`. It places the items.

| `VirtualState` member | Purpose |
|---|---|
| `Realize(viewport, output)` | Add each item to mount, and set `ContentSize` and `ItemCount`. |
| `NeedsRealize(viewport)` | Return true when the committed items no longer agree with the viewport. |
| `OffsetOf(viewport, key)` | Return the scroll offset of an item for `ElementHandle.ScrollToItem`. |
| `Commit()` | Make the last `Realize` result current. |
| `Cancel()` | Discard the last `Realize` result and the pending inputs. |
| `Dispose()` | Release the state. |

`Realize` must keep all changes pending until `Commit`. Goo calls `Cancel` when an item fails to mount.

Items use content coordinates. The origin is the start of the content box at scroll offset zero, so a scroll offset is also the content coordinate at the start of the viewport. Padding is not part of the content size.

| `VirtualItem` member | Meaning |
|---|---|
| `Key` | Stable and unique in one result. |
| `Index` | Non-negative position in the whole collection. Goo reports it as `PositionInSet`. |
| `X`, `Y` | Content coordinates. |
| `Width`, `Height` | Nil (omitted) takes the size from the content. A set value must be finite and nonnegative. |
| `Content` | Nil keeps the content already mounted for this key. When supplied, `Content.Key` must be `nil` or strictly equal to `VirtualItem.Key` (a mismatched non-null `Content.Key` throws `InvalidOperationException`). |

Goo wraps each item in a keyed, absolutely positioned element. The wrapper has the list item role while the `Virtual` element has the list role. An item that leaves the result unmounts through the ordinary lifecycle, including focus, pointer capture, handles, and accessibility state.

`VirtualViewport` gives visible content size, scroll offset, resolved gaps, flex direction and wrap, and mounted items. `Child(index).Size` is the layout size before device-pixel rounding. Use it for measured row offsets. `Measured` is false until current content has a layout. `FocusedChild` contains keyboard focus. Return true from `NeedsRealize` while measurements settle.

Goo calls `NeedsRealize` after each layout and scroll. A true result runs `Realize` again in the same frame, for at most three passes, and then in the next frames.

Set `output.ScrollOffset` to move the scroll position together with the items, for example to keep an anchor row in place when rows above it change size. A scroll in progress keeps its remaining distance. Own tail-following state in the list or log view. `ElementHandle.MetricsChanged` reports scroll range changes, and `JumpTo` can move to the new end before paint.
Set `output.AnchorKey` to the retained visible row key to keep its first surviving content node at the same vertical position after layout. No descendant adjustment is applied at vertical scroll offset zero. Implement `BoundsOf` with measured or estimated item bounds for aligned scrolling.

## Animate computed bounds changes

Set `Element.LayoutTransition` (or `Style.LayoutTransition`) to a `LayoutTransition(TimeSpan, easing)` value to glide application changes to a mounted element's computed position and size. Resize, scale, resource updates and placement apply at once without restarting the animation. Style `TransitionProperties` owns declared style values. Painting, hit testing, metrics and accessibility use the same visual rectangle. Single-line flex placement and absolute insets follow visible sizes without remeasuring children. Wrapped flex and custom layouts keep their target local placement. A clipping element clips to its interpolated bounds. See [layout bounds simulations](motion.md#layout-bounds-simulations).

## Owned image sources

`Image.Source` and `Style.BackgroundImageSource` accept an `ImageSource` (including `DynamicImageSource : ImageSource`).
Load images from files, bytes, or streams with `ImageSource.FromFile`, `FromBytes`, `FromStream`, or deferred `ImageSource.FromAsync(loader)`. Goo cancels an `ImageSource.FromAsync` load when its last mounted consumer unmounts or changes source.

`Image.Placeholder` and `Image.Fallback` fill and clip to the image box while the
source is pending or failed. They do not set its measured size. Completion updates
the image on the UI thread without an app rebuild call. `Image.OnLoadFailed` gets the
exception of a failed `FromAsync` loader.

`Assets.Open(name, assembly = nil)` and `Assets.ReadAllBytes(name, assembly = nil)` first resolve
the exact manifest resource name, then a file under `AppContext.BaseDirectory`.
The caller disposes an opened stream. `<GooAsset Include="assets/**" />` copies files
for normal builds and embeds them for single-file or NativeAOT builds.

`.slang` files inside the project compile and embed automatically. Load them with
`Shader("Shaders/background.slang")` (or `Shader("Shaders/background.slang", assembly)` in libraries).
`Shader.FromFile(path)` loads a compiled file.

See [image loading and ownership](../images.md) for loading, decoding, buffer
transfer, provider lifetime and memory-pressure behavior.

Provider version updates keep the last-good version visible until a replacement is ready.
Changing to a pending source clears the previous image.

## Observe mounted element metrics

Subscribe to `ElementHandle.MetricsChanged` on the UI thread. It runs after the first layout that follows a mount, then after each change, and does not rebuild a `Cell`. A `Cell` that reads a handle property in `Build` rebuilds when that property changes. The immutable snapshot contains `IsMounted`, `BorderBox`, `ContentBox`, `ScrollOffset`, `ScrollRange`, `RawBorderBox`, `IsAtEndX`, and `IsAtEndY`. `RawBorderBox` is the transformed layout box before device-pixel snapping. Other boxes describe painted geometry in window logical coordinates.

Goo calls listeners after reconciliation, layout, rect refresh, and scroll stepping settle. Detach produces one final `IsMounted = false` snapshot after tree disposal. A detach followed by reattach in the same update reports only the final mounted state.

A new handle subscribed during metrics delivery waits for the next update. Changes to an accepted handle follow live event behavior.

## Control scrolling

Set `OverflowX` or `OverflowY` to `Scroll` and attach an `ElementHandle`. `ScrollTo` updates the smoothed target, `JumpTo` applies an immediate clamped offset, and `ScrollIntoView` adjusts every scrollable ancestor. `ScrollOffset` is the displayed position and `ScrollRange` is the maximum legal X/Y offset.
`JumpTo` calls made by metrics listeners refresh rectangles before the current frame is painted, so a second scroll viewport can follow the reported offset without a one-frame visual delay.

```gsharp
viewport.ScrollToItem(key, ScrollAlignment.Center)
let target = viewport.ScrollOffsetOf(key, ScrollAlignment.End)
let saved = viewport.VisibleAnchor
if let anchor = saved { viewport.RestoreAnchor(anchor) }
```

`ScrollToItem(key, alignment: ScrollAlignment.Start, settle: true)` moves immediately and settles while visible items are measured. `Nearest` moves only enough to reveal the item. An unknown key on a mounted virtual element is held for up to three frames and applied at the first realization that knows it. A later scroll call, user scroll or unmount cancels the request. Set `settle: false` for one immediate move. `RestoreAnchor` also settles while items are measured. `ScrollOffsetOf` returns the measured or estimated target for `ScrollTo` or an animation. `VisibleAnchor` stores the first visible item key and its signed viewport offset.
`IsScrollSettling` reports whether measurement is still correcting the request.

`ScrollTo(y: 0.0)` and `JumpTo(y: 0.0)` keep the horizontal offset. `ScrollToEnd()` animates both scrollable axes to their range ends. `IsAtEndX` and `IsAtEndY` on a handle or metrics snapshot are true when the range is zero or the offset is within one device pixel of its end.

`handle.SelectText(start, end)` focuses a text control and selects UTF-16 offsets `[start, end)`. The selection ends with the text. Before mount, it retains one request until the next mount and layout. A later request replaces it. Unmount clears it. A mounted non-text control returns false.

`ScrollbarVisibility.Auto` shows the built-in thumb during hover and wheel, programmatic, or drag scrolling, and then fades it. `Always` keeps it visible and draggable without idle frames. `Hidden` hides only the built-in thumb.

A custom thumb can derive content size as viewport size plus scroll range. Its length is `track * viewport / content`, and its position is `(track - thumb) * offset / range`. Use `JumpTo` while dragging so content stays under the pointer.

For custom text clients, see [custom IME positioning](input.md#position-a-custom-ime).


For decoding, thumbnails and raster density, see [images](../images.md).
