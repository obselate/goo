package Goo.CoreBehaviorTests

import Goo
import System
import System.Collections.Generic
import Xunit

class Area1ContractTests {
  @Fact
  func StyleValueEqualityAndAxesAndColorHelpers() {
    let a = Length.Pixels(12.0)
    let b = Length.Pixels(12.0)
    let negZero = Length.Pixels(-0.0)
    let posZero = Length.Pixels(0.0)
    Assert.True(a == b)
    Assert.False(a != b)
    Assert.Equal(a.GetHashCode(), b.GetHashCode())
    Assert.True(negZero == posZero)
    Assert.Equal(negZero.GetHashCode(), posZero.GetHashCode())

    let h = Edges.Horizontal(10)
    Assert.True(h.HasLeft && h.HasRight && !h.HasTop && !h.HasBottom)
    Assert.Equal(Length.Pixels(10), h.Left)
    Assert.Equal(Length.Pixels(10), h.Right)

    let v = Edges.Vertical(6)
    Assert.True(v.HasTop && v.HasBottom && !v.HasLeft && !v.HasRight)
    Assert.True(h != v)
    Assert.True(Edges.Horizontal(10) == h)
    Assert.Equal(Edges.Horizontal(10).GetHashCode(), h.GetHashCode())

    let red = Color.Rgb(255, 0, 0)
    let blue = Color.Rgb(0, 0, 255)
    let ch = Edges[Color].Horizontal(red)
    let cv = Edges[Color].Vertical(blue)
    Assert.True(ch.HasLeft && ch.HasRight && !ch.HasTop && !ch.HasBottom)
    Assert.True(cv.HasTop && cv.HasBottom && !cv.HasLeft && !cv.HasRight)
    Assert.True(ch == Edges[Color].Horizontal(red))
    Assert.True(ch != cv)

    Assert.Equal(BoxShadow{}, BoxShadow{ OffsetX: 0 })

    let hex = Color.Hex(0x112233u)
    Assert.Equal(Color.Rgb(0x11, 0x22, 0x33), hex)
    Assert.Equal(1.0F, hex.A)
    Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = Color.Hex(0x1000000u) })

    let mid = Color.Lerp(Color.Rgb(0, 100, 200), Color.Rgb(100, 200, 0), 0.5)
    Assert.True(MathF.Abs(mid.R - 50.0F / 255.0F) < 0.002F)
    Assert.True(MathF.Abs(mid.G - 150.0F / 255.0F) < 0.002F)
    Assert.True(MathF.Abs(mid.B - 100.0F / 255.0F) < 0.002F)
    Assert.Equal(1.0F, mid.A)
  }

  @Fact
  func GenericMotionAndPaintSlotsDriveNodesWithoutRebuild() {
    let cell = Area1MotionCell()
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let buildsAfterMount = cell.Builds
      cell.OpacityAnim.Set(0.25)
      cell.RadiusAnim.Set(Length.Pixels(16))
      cell.BgAnim.Set(Color.Hex(0x336699u))
      cell.CallbackAnim.Set(7.0)
      window.UpdateTree()
      Assert.Equal(buildsAfterMount, cell.Builds)
      Assert.Equal(7.0, cell.LastCallback)
      let node = cell.BoxHandle.AttachedNode()!!
      Assert.Equal(0.25F, node.Opacity)
      Assert.Equal(16.0F, node.BorderRadius.Value)
      Assert.Equal(Color.Hex(0x336699u), node.BackgroundColor)

      cell.RebuildAnim.Set(5.0)
      window.UpdateTree()
      Assert.True(cell.Builds > buildsAfterMount)
      Assert.NotNull(MotionConverters.For[float64](0.0))
      Assert.NotNull(MotionConverters.For[Color](Color.Black))
      Assert.NotNull(MotionConverters.For[Point](Point{}))
      Assert.NotNull(MotionConverters.For[Length](Length.Pixels(4)))
    } finally { window.Close() }
  }

  @Fact
  func KeylessCellMountAndPublicPortalChildren() {
    let portal = Portal()
    portal.Children = []Blob{ Text("inside-portal") }
    Assert.Single(portal.Children)

    let root = Area1MountAndPortalCell()
    let window = Window{ Root: root, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let tree = window.Tree!!
      Assert.Equal(4, tree.Children.Count)
      Assert.Equal("factory:7", tree.Children[0].Content)
      Assert.Equal("input:11", tree.Children[1].Content)
      Assert.Equal("input-factory:13:9", tree.Children[2].Content)
      Assert.True(tree.Children[3].IsPortal)
      Assert.Equal("portal-child", tree.Children[3].Children[0].Content)
    } finally { window.Close() }
  }

  @Fact
  func ContextDefaultAndReactiveTryReadWakeOnLaterValue() {
    let defaultCtx = Context[int32](42)
    let optionalCtx = Context[string]()
    let cell = Area1ContextCell(defaultCtx, optionalCtx)
    let window = Window{ Root: cell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      Assert.Equal(42, defaultCtx.Read(window))
      Assert.False(optionalCtx.TryRead(window, out var missing))
      Assert.Equal("42:none", window.Tree!!.Content)

      optionalCtx.Set(window, "hello")
      window.UpdateTree()
      Assert.True(optionalCtx.TryRead(window, out var present))
      Assert.Equal("hello", present)
      Assert.Equal("42:hello", window.Tree!!.Content)

      defaultCtx.Set(window, 99)
      window.UpdateTree()
      Assert.Equal("99:hello", window.Tree!!.Content)

      cell.UseScope.Value = true
      window.UpdateTree()
      Assert.Equal("7:scoped", window.Tree!!.Children[0].Content)
    } finally { window.Close() }
  }

  @Fact
  func StatePeekUpdateAndSafePrimaryCtorCell() {
    let previous = Application.VerifyState
    Application.VerifyState = false
    Area1SafeProbe.Builds = 0
    let counter = State[int32](1)
    let safeCell = Area1SafeDataCell("ok", Color.Hex(0x112233u), counter)
    let window = Window{ Root: safeCell, Size: LayoutSize(200, 100) }
    try {
      window.UpdateTree()
      let builds = Area1SafeProbe.Builds
      Assert.Equal(1, counter.Peek())
      Assert.Equal("ok:1", window.Tree!!.Content)

      // Callback that touches no State should skip rebuild on safe initonly Cell.
      window.PlatformInput.PointerMove(0, PointerDevice.Mouse, 10, 10, KeyModifiers{}, 0)
      window.UpdateTree()
      Assert.Equal(builds, Area1SafeProbe.Builds)

      // State.Update computes next value and rebuilds subscribed Cell.
      counter.Update(v -> v + 4)
      window.UpdateTree()
      Assert.Equal(builds + 1, Area1SafeProbe.Builds)
      Assert.Equal("ok:5", window.Tree!!.Content)

      // Equal State.Update does not rebuild.
      counter.Update(v -> v)
      window.UpdateTree()
      Assert.Equal(builds + 1, Area1SafeProbe.Builds)
    } finally {
      window.Close()
      Application.VerifyState = previous
    }

    let unsafeCell = Area1UnsafeMutableCell()
    let unsafeWin = Window{ Root: unsafeCell, Size: LayoutSize(200, 100) }
    try {
      unsafeWin.UpdateTree()
      let before = unsafeCell.Builds
      unsafeWin.PlatformInput.PointerMove(0, PointerDevice.Mouse, 10, 10, KeyModifiers{}, 0)
      unsafeWin.UpdateTree()
      Assert.Equal(before + 1, unsafeCell.Builds)
    } finally { unsafeWin.Close() }
  }

  @Fact
  func InputValidationGuardsRejectInvalidValues() {
    Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = VirtualItem{ Index: -1 } })
    Assert.Throws[ArgumentOutOfRangeException](() -> {
      let img = Image()
      img.Fit = ImageFit(99)
    })
    Assert.Throws[ArgumentNullException](() -> {
      let _ = Each[string](Area1NullRef[IReadOnlyList[string]]{}.Value, s -> s, s -> Text(s))
    })
    Assert.Throws[ArgumentNullException](() -> {
      let _ = Color.Parse(Area1NullRef[string]{}.Value)
    })
    let badVirtual = Window{
      Root: Area1InvalidVirtualCell(),
      Size: LayoutSize(100, 100),
    }
    try {
      Assert.Throws[ArgumentOutOfRangeException](() -> badVirtual.UpdateTree())
    } finally { badVirtual.Close() }
  }
}

private struct Area1NullRef[T] {
  internal var Value T
}

internal class Area1SafeProbe {
  shared { internal var Builds int32 }
}

internal class Area1MotionCell : Cell {
  internal let BoxHandle ElementHandle = ElementHandle()
  internal let OpacityAnim Anim[float64]
  internal let RadiusAnim Anim[Length]
  internal let BgAnim Anim[Color]
  internal let CallbackAnim Anim[float64]
  internal let RebuildAnim Anim[float64]
  internal var Builds int32
  internal var LastCallback float64

  init() {
    OpacityAnim = AnimateValue(1.0)
    RadiusAnim = AnimateValue(Length.Pixels(4))
    BgAnim = AnimateValue(Color.Black)
    CallbackAnim = AnimateValue[float64](0.0, (v float64) -> { LastCallback = v })
    RebuildAnim = Animate(0.0)
  }

  public override func Build() Blob {
    Builds++
    let style = Style{ Width: 100, Height: 40 }
    style.BindPaint(PaintSlot.BackgroundColor, BgAnim)
    return Container{ Handle: BoxHandle, BasedOn: style, Text(RebuildAnim.Value.ToString()) }
      .WithPaint(PaintSlot.Opacity, OpacityAnim)
      .WithPaint(PaintSlot.BorderRadius, RadiusAnim)
  }
}

internal class Area1FactoryChild : Cell {
  private let tag int32
  init(tag int32) { this.tag = tag }
  public override func Build() Blob -> Text("factory:$tag")
}

internal class Area1InputChild : Cell[int32] {
  protected override func Build(input int32) Blob -> Text("input:$input")
}

internal class Area1InputFactoryChild : Cell[int32] {
  private let extra int32
  init(extra int32) { this.extra = extra }
  protected override func Build(input int32) Blob -> Text("input-factory:$input:$extra")
}

internal class Area1MountAndPortalCell : Cell {
  public override func Build() Blob {
    let portal = Portal()
    portal.Children = []Blob{ Text("portal-child") }
    return Column{
      Children: []Blob{
        Cell.Mount(() -> Area1FactoryChild(7)),
        Cell.Mount[int32, Area1InputChild](11),
        Cell.Mount[int32, Area1InputFactoryChild](13, () -> Area1InputFactoryChild(9)),
        portal,
      },
    }
  }
}

internal class Area1ContextCell : Cell {
  private let defaultCtx Context[int32]
  private let optionalCtx Context[string]
  internal let UseScope State[bool] = State[bool](false)

  init(defaultCtx Context[int32], optionalCtx Context[string]) {
    this.defaultCtx = defaultCtx
    this.optionalCtx = optionalCtx
  }

  public override func Build() Blob {
    if UseScope.Value {
      return defaultCtx.Scope(7, () -> optionalCtx.Scope("scoped", () -> Container{
        Children: []Blob{ Cell.Mount(() -> Area1ContextLeaf(defaultCtx, optionalCtx)) },
      }))
    }
    let num = defaultCtx.Read()
    let text = if optionalCtx.TryRead(out var value) { value } else { "none" }
    return Text("$num:$text")
  }
}

internal class Area1ContextLeaf : Cell {
  private let defaultCtx Context[int32]
  private let optionalCtx Context[string]

  init(defaultCtx Context[int32], optionalCtx Context[string]) {
    this.defaultCtx = defaultCtx
    this.optionalCtx = optionalCtx
  }

  public override func Build() Blob {
    let num = defaultCtx.Read()
    let text = if optionalCtx.TryRead(out var value) { value } else { "none" }
    return Text("$num:$text")
  }
}

internal class Area1SafeDataCell : Cell {
  private let label string
  private let tint Color
  private let counter State[int32]

  init(label string, tint Color, counter State[int32]) {
    this.label = label
    this.tint = tint
    this.counter = counter
  }

  public override func Build() Blob {
    Area1SafeProbe.Builds++
    return Text{
      Content: "$label:${counter.Value}",
      Color: tint,
      Width: 100,
      Height: 40,
      OnPointerMove: _ -> { },
    }
  }
}

internal class Area1UnsafeMutableCell : Cell {
  internal var Builds int32

  public override func Build() Blob {
    Builds++
    return Text{
      Content: "unsafe:$Builds",
      Width: 100,
      Height: 40,
      OnPointerMove: _ -> { },
    }
  }
}

internal class Area1InvalidVirtualCell : Cell {
  public override func Build() Blob -> Virtual{
    Source: Area1InvalidVirtualSource(),
    Width: 100,
    Height: 100,
  }
}

internal class Area1InvalidVirtualSource : VirtualState, VirtualSource {
  public func State(current VirtualState?) VirtualState -> this
  public override func NeedsRealize(viewport VirtualViewport) bool -> false
  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    output.ItemCount = -1
  }
}
