## Size flexible content

```gsharp
Container{
    FlexDirection: FlexDirection.Row,
    Text{Content: "A long label can wrap", FlexGrow: 1, MinWidth: 0},
    Container{FlexGrow: 1, MinWidth: 0, MinHeight: 0, OverflowY: Overflow.Scroll},
}
```

- `FlexShrink` defaults to 1. Set it to 0 to disable shrinking.
- An explicit `MinWidth` or `MinHeight` sets the axis minimum.
- Without an explicit minimum, `Scroll` or `Hidden` overflow permits zero.
- Otherwise, an authored axis size is the minimum, unless you set `FlexShrink`. Without an authored size, content sets it.
- Wrapping Text stops shrinking at its widest word. `MinWidth: 0` permits narrower text and word breaks.
- Use flexible regions inside a sized parent. Scroll content that cannot fit.

See [Style](style.md) for the property contracts.

## Row, column, and flexible spacers

```gsharp
Row{Gap: 8, Text("Title"), Container{Flex: 1}, Button(){Text("Close")}}
Container{Position: PositionType.Absolute, Inset: 0}
Text{Content: "Flexible", Flex: 1, MinWidth: 0}
```

- `Row` and `Column` fix the main axis and have no `FlexDirection` property. A `Style` or state style that sets `FlexDirection` throws at mount.
- Use `Container{Flex: 1}` (or parent `JustifyContent.SpaceBetween`) for flexible space between siblings.
- `Flex: n` sets grow n, shrink 1, and basis 0. It does not change the automatic minimum. `FlexGrow`, `FlexShrink` and `FlexBasis` on the same element win over it.
- Alignment enums (`AlignItems`, `AlignSelf`, `AlignContent`, `JustifyContent`) use `Start` and `End`.
- `Inset` accepts `Edges` in top, right, bottom, left order (`Edges.Horizontal(v)`, `Edges.Vertical(v)`, `Edges.Only(...)`). A uniform length sets every edge. `Top`, `Right`, `Bottom`, `Left`, `Start` and `End` on the same element win over it.
- `PositionType.Absolute` takes a child out of the flow in every layout. The other children and the size of the parent ignore it.
- A stretched child in `Grid`, `Dock` or `Overlay` that has a `Width`, a `Height`, a maximum or a bigger minimum keeps that size at the start of its slot, also when it is bigger than the slot. With an `AspectRatio` it fills one axis, and the ratio gives the other.
- A `Grid` with `Fr` tracks fits its content where the parent gives it no size, for example in a `Column` with `AlignItems.Start`.
- Built-in layout helpers include `Grid` (`Grid.AutoFill`, `Grid.AutoFit`, `GridTrack.Repeat`), `Dock` (`Dock.Place`), and `Overlay` (`Overlay.Center`), and custom layout traits use `LayoutKey[T].Set`/`Has`/`Get`/`Clear`.

## Relative and intrinsic lengths

```gsharp
Container{Width: Length.Percent(100), MaxHeight: Length.Vh(25)}
Container{Width: Length.FitContent(Length.Px(520))}
```

- Numbers are layout units (`Length.Px`). Use `Length.Px`, `Length.Percent`, `Length.Em`, `Length.Rem`, `Length.Vw`, `Length.Vh`, `Length.Vmin`, and `Length.Vmax`.
- `Em` uses the element's computed font size. In `FontSize`, it uses the parent's font size. `Rem` uses the root font size. Platform text scale applies once.
- `Vw`, `Vh`, `Vmin`, and `Vmax` use percentages of the window layout viewport.
- `Length` is a compact 8-byte `(LengthUnit, float32)` value. `+` and `-` work only on matching scalar units (and `*`/`/` by a number). Mixing units (such as `Length.Percent(100) - Length.Rem(2)` or `Length.Em(1) + 4`) throws `ArgumentException`. Use flex (`Flex: 1`), `Padding`, `Margin`, or `Grid` tracks instead.
- `FontSize` accepts layout units, `Em`, and `Rem`, but not percentages or viewport units.
- `Length.MinContent`, `Length.MaxContent`, and `Length.FitContent(limit)` apply to width, height, their minimum and maximum bounds, and `FlexBasis`. `Length.FitContent(limit)` requires a finite `Px` limit.
- In a custom layout callback, `context.ResolveLength(value, LayoutAxis.Horizontal)` resolves percentages against the available content width. `Vertical` uses height. `Em` uses the custom-layout container's font size. Automatic and intrinsic values return `nil`. A nonzero percentage without a finite basis also returns `nil`.

| Style properties | `Em`, `Rem`, `Vw`, `Vh`, `Vmin`, `Vmax` |
| --- | --- |
| `Width`, `Height`, `MinWidth`, `MinHeight`, `MaxWidth`, `MaxHeight`, `FlexBasis` | All scalar units |
| `Padding`, `PaddingStart`, `PaddingEnd`, `Margin`, `MarginStart`, `MarginEnd`, `Gap`, `RowGap`, `ColumnGap` | All scalar units, including each `Edges` component |
| `Inset`, `Left`, `Start`, `Top`, `Right`, `End`, `Bottom`, `TransformOriginX`, `TransformOriginY` | All scalar units |
| `FontSize` | `Px`, `Em`, and `Rem` only |
| `BorderRadius`, `BorderTopLeftRadius`, `BorderTopRightRadius`, `BorderBottomLeftRadius`, `BorderBottomRightRadius` | All scalar units. A percentage uses the shorter side of the element |
| `BorderWidth`, `BorderStartWidth`, `BorderEndWidth`, `OutlineWidth`, `OutlineOffset`, `TextStrokeWidth`, `LetterSpacing` | All of them, but no percentages |

An `AnimatedStyle` takes the same units. Inline text styles (`TextSpan`, `StyleRanges`, editor layers) take `Px`, `Em` and `Rem`.

## Padding and margin

`Padding` and `Margin` accept pixel numbers or `Edges`. Two arguments mean
vertical and horizontal, not top and left. Three and four arguments follow CSS
order. Use named edges to set only specific sides. Omitted sides keep their
`Element.Style` values, or default to zero. Use a uniform base to
explicitly clear the other sides.

`PaddingStart`, `PaddingEnd`, `MarginStart`, and `MarginEnd` remain available for
direction-aware edges.

`Length.Auto` as a margin takes the free space on that side, in every layout.
`Margin: Length.Auto` centers an element.

```gsharp
Container{ Padding: 8, Margin: Edges(4, 12) }
Container{ Padding: Edges(4, 12, 8), Margin: Edges(4, 8, 12, 16) }
Container{ Style: cardStyle, Padding: Edges{ Top: 10, Left: 6 } }
Container{ Style: cardStyle, Padding: Edges(0){ .Top: 10, .Left: 6 } }
```

## Border edges

`BorderWidth` uses length-valued `Edges`. `BorderColor` uses `Edges[Color]`.
Plain numbers and colors still set every border edge. Named sides set only those
edges, while two to four positional values follow the same CSS order as padding.
`BorderStartWidth`, `BorderEndWidth`, `BorderStartColor`, and `BorderEndColor`
remain direction-aware. Box borders apply to box elements only (`Shape` draws vector paint through `Fill` and `Stroke`, and rejects box `Background*` and `Border*` properties).

```gsharp
let red = Color.Rgb(255, 0, 0)
let blue = Color.Rgb(0, 0, 255)
Container{ BorderWidth: 2, BorderColor: red }
Container{ BorderWidth: Edges{ Top: 2, Left: 4 }, BorderColor: Edges[Color]{ Top: red, Left: blue } }
```

## Size-dependent layout

Use `Sized` to build responsive content from the element's allotted content-box size in layout units without waiting for a second frame:

```gsharp
// Zero-boxing integer breakpoint key (rebuilds only when the bucket changes)
Sized(
    (size LayoutSize) -> size.Width < 600 ? 0 : size.Width < 1024 ? 1 : 2,
    (bucket int32) -> bucket == 0 ? CompactPane() : WidePane(bucket == 2)
){ .Flex: 1 }

// Zero-boxing custom key type (enum, tuple, record, or string)
Sized.Create((size LayoutSize) -> size.Width < 720 ? LayoutMode.Compact : LayoutMode.Split, (mode LayoutMode) -> BuildPane(mode))

// Raw size builder (rebuilds on every rounded device-pixel content-box change)
Sized((size LayoutSize) -> Text("Width: ${size.Width:0}")){ .Width: Length.Percent(100), .Height: 32 }
```

- `Sized` is a sealed `Element` and accepts standard box style properties (`Flex`, `Width`, `Height`, `Padding`, `Margin`).
- `Sized` has zero intrinsic size so its content cannot expand it. Set `Flex`, `Width`, or `Height` on the `Sized` itself, or put it in a `Grid` track. A sized parent alone is not enough: inside `Container{ Flex: 1 }` it gets height 0.
- Builders receive the container's content-box `LayoutSize` in layout units (after padding and border).
- Keyed builders evaluate `selectKey` on resize, compare keys with `EqualityComparer[TKey].Default`, skip child rebuilds when the key is unchanged while still rearranging child geometry, and preserve `State` and `Context` subscriptions from both `selectKey` and `build`.
- Nested `Sized`, `Virtual` inside `Sized`, `Sized` inside `Virtual`, and `Sized` inside `Portal` converge in one frame.

## Retained custom layout

Set `Container.Layout` to an immutable `LayoutAlgorithm` to replace the container's
flex algorithm while keeping its mounted children, styles, input, accessibility,
and rendering. A policy implements `Measure(context, available)` and
`Arrange(context, finalSize)`. Both sizes describe the container's **content** area;
Goo handles its padding and border. Positive infinity is allowed only in available
constraints. Desired sizes and arranged rectangles must be finite, nonnegative in
size, and representable by the renderer's 32-bit logical coordinates.

`context.MeasureChild(index, available)` asks the existing child subtree for its
desired margin-box size. It handles wrapping text, images, nested flex layouts, and
nested custom panels. It does not reconcile or remount children. During `Arrange`,
call `context.ArrangeChild(index, bounds)` exactly once for every child index,
including hidden children. Bounds are margin boxes relative to the content origin;
Goo subtracts child margins before arranging the child's border box. A child fills its
bounds, but keeps its own `Width`, `Height`, minimum, maximum and `AspectRatio`, also when
they are bigger than the bounds, as in `Grid`, `Dock` and `Overlay`. To know that size
first, measure the child with `LayoutConstraint.Exactly`. To align a child instead, measure it
with `LayoutConstraint.AtMost` and arrange it at its measured size. Percentages of a child
refer to the size of its last `MeasureChild` in the same callback, or to its bounds without
one. Normal relative
child offsets still apply. Custom layout owns track and gap policy. Portals and children with
`PositionType.Absolute` do not participate. Goo places an absolute child from its
insets, as in flex. Child indices follow declaration order without them. Scroll
extents and layout transitions include custom placements. On an axis that scrolls,
`finalSize` is at least the measured content. A container with a layout does not shrink
below its content in a flex parent: Goo measures it with a width of 0, and `MeasureChild`
then returns the smallest width of each child.

Arranged bounds and cached sizes remain unrounded. Absolute child rectangles snap
to `Window.PixelScale`. Density changes rearrange children. Positive sizes and
border widths have a one-device-pixel minimum.

A context is valid only on the UI thread inside its current callback. Out-of-phase use, duplicate or
missing arrangements, invalid sizes, reentrant window layout, and more than 64
nested custom measurement callbacks throw. Do not mutate the UI or an algorithm's configuration
inside its callbacks. Replace a policy object when its configuration changes.
Content, font, image, child-list, and child-style changes invalidate affected
measurements automatically; changing available width uses a new constraint key.

Each layout callback permits at most `min(65536, max(32, childCount * 16))`
calls to `MeasureChild`.

```gsharp
class VerticalLayout : LayoutAlgorithm {
  public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
    var width = 0.0
    var height = 0.0
    for i in 0 ... context.ChildCount {
      let child = context.MeasureChild(i, LayoutConstraint.Exactly(available.Width), LayoutConstraint.Unbounded)
      width = System.Math.Max(width, child.Width)
      height += child.Height
    }
    return LayoutSize(width, height)
  }

  public func Arrange(context LayoutContext, finalSize LayoutSize) {
    var y = 0.0
    for i in 0 ... context.ChildCount {
      let child = context.MeasureChild(i, LayoutConstraint.Exactly(finalSize.Width), LayoutConstraint.Unbounded)
      context.ArrangeChild(i, ElementRect{
        Y: y, Width: finalSize.Width, Height: child.Height,
      })
      y += child.Height
    }
  }
}
```


## Layout position simulations

See [motion](motion.md#layout-bounds-simulations) for position simulations.

## Text language and user scaling

`Language` sets the inherited BCP 47 language used for text shaping. The user's text scale is
`PlatformPreferences.TextScaleFactor`, read through `Window.Preferences`.

## Coordinate systems and offsets

| Value | Coordinate space |
| --- | --- |
| `ElementHandle.BorderBox` / `ContentBox` | Painted geometry in window logical coordinates (after scrolling, transforms, and device-pixel snapping). |
| `ElementHandle.RawBorderBox` | Transformed layout border box in window logical coordinates before device-pixel snapping. |
| `ElementHandle.ScrollOffset` / `ScrollRange` | Scroll position and legal scroll range inside the element's content box (origin at top-left of scrollable content). |
| `LayoutContext.ArrangeChild(index, bounds)` | Slot for the child margin box relative to the custom-layout container's content-box origin `(0, 0)`. |
| `PointerEvent.WindowPosition` vs `Position` | Logical window coordinates vs element border-box local coordinates (inverse-transformed for rotated/scaled elements). |
| `Portal.AnchorRect` vs `CollisionBounds` | `AnchorRect` is in the anchor's local border-box coordinates; `CollisionBounds` is in window logical coordinates. |

## Scroll large content

- Positions use float32. Placement drifts beyond 16,777,216 pixels of content.
- Scroll calls on an unmounted `ElementHandle` wait for the next mount and layout. A negative position is 0.
- `JumpTo` is immediate. `ScrollTo` animates containers and is immediate in text editors.
- `ElementHandle.ScrollToItem(key)` jumps to a virtual row.
