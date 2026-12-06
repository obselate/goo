package Goo

import System
import System.Diagnostics
import System.Text

internal class ScrollbarFixtures {
  func DescriptorChangesArrangeMountedVirtualPartsContract() bool {
    let cell = ScrollbarDescriptorSwitchCell()
    let window = Window{ Root: cell, Size: LayoutSize(200, 160), }
    try {
      window.UpdateTree()
      let viewport = window.Tree!!
      cell.Visibility = ScrollbarVisibility.Hidden
      cell.Rebuild()
      window.UpdateTree()
      if ScrollbarParts.ActiveChildren(viewport).Count != 0 { return false }
      cell.Descriptor = Scrollbar{}
      cell.Visibility = ScrollbarVisibility.Always
      cell.Rebuild()
      window.UpdateTree()
      if ScrollbarParts.Children(viewport).Count != 0 { return false }
      let thumb = ElementHandle{}
      let magenta = Color.Rgb(255, 0, 255)
      cell.Descriptor = Scrollbar{
        Thickness: 10, Inset: 0, MinThumbLength: 20,
        Thumb: Container{ Handle: thumb, BackgroundColor: magenta },
      }
      cell.Rebuild()
      window.UpdateTree()
      if !thumb.IsMounted || thumb.BorderBox.Width != 10 || thumb.BorderBox.Height <= 0 {
        throw InvalidOperationException(
          "Replacement thumb: mounted=${thumb.IsMounted}, width=${thumb.BorderBox.Width}, "
          + "height=${thumb.BorderBox.Height}")
      }
      if window.Tree != viewport || cell.Viewport.ScrollRange.Y != 3040
        || viewport.Rect.W != 200.0F || viewport.Rect.H != 160.0F
        || thumb.AttachedNode()!!.BackgroundColor != magenta { return false }
      for index in 0 ... 3 {
        if !viewport.FlexMeasures.HasCommitted || window.UpdateTree(0.0) { return false }
      }
      return true
    } finally { window.Close() }
  }

  func DescriptorGeometryAndVisibilityContract() bool {
    var zeroRejected bool
    var nonFiniteRejected bool
    var overflowRejected bool
    try {
      let ignored = Scrollbar{ Thickness: 0.0 }
    } catch (error ArgumentOutOfRangeException) {
      zeroRejected = error.ParamName == "Thickness"
    }
    try {
      let ignored = Scrollbar{ FadeMs: Double.NaN }
    } catch (error ArgumentOutOfRangeException) {
      nonFiniteRejected = error.ParamName == "FadeMs"
    }
    try {
      let ignored = Scrollbar{ HitThickness: Double.MaxValue }
    } catch (error ArgumentOutOfRangeException) {
      overflowRejected = error.ParamName == "HitThickness"
    }
    if !zeroRejected || !nonFiniteRejected || !overflowRejected { return false }
    let descriptor = scrollbar(8.0, 20.0, 3.0, 40.0, false)
    let root = mountScrollViewportWith(nil, descriptor,
      ScrollbarVisibility.Auto, ScrollbarVisibility.Always, 100.0, 300.0)
    var vertical ScrollThumbGeometry
    if root.Children.Count != 1 || root.ScrollbarX != nil || root.ScrollbarY != descriptor
      || !verticalScrollThumb(root, out vertical)
      || vertical.TrackBounds.X != 89.0F || vertical.TrackBounds.Y != 3.0F
      || vertical.TrackBounds.W != 8.0F || vertical.TrackBounds.H != 94.0F
      || vertical.Bounds.X != 89.0F || vertical.Bounds.Y != 3.0F
      || vertical.Bounds.W != 8.0F || vertical.Bounds.H != 40.0F
      || vertical.HitBounds.X != 83.0F || vertical.HitBounds.W != 17.0F
      || vertical.Maximum != 200.0F || root.ScrollBarAlpha != 1.0F {
        return false
      }
    let parts = ScrollbarParts.Children(root)
    if parts.Count != 2 || ScrollbarParts.ActiveChildren(root).Count != 2 {
      return false
    }
    var hasTrack bool
    var hasThumb bool
    for part in parts {
      if part.Rect.X == vertical.TrackBounds.X && part.Rect.Y == vertical.TrackBounds.Y
        && part.Rect.W == vertical.TrackBounds.W && part.Rect.H == vertical.TrackBounds.H {
          hasTrack = true
        }
      if part.Rect.X == vertical.Bounds.X && part.Rect.Y == vertical.Bounds.Y
        && part.Rect.W == vertical.Bounds.W && part.Rect.H == vertical.Bounds.H {
          hasThumb = true
        }
    }
    if !hasTrack || !hasThumb { return false }

    let hiddenRoot = mountScrollViewportWith(nil, descriptor,
      ScrollbarVisibility.Auto, ScrollbarVisibility.Hidden, 100.0, 300.0)
    if verticalScrollThumb(hiddenRoot, out vertical) || hiddenRoot.ScrollBarAlpha != 0.0F
      || ScrollbarParts.ActiveChildren(hiddenRoot).Count != 0 {
        return false
      }

    let nilRoot = mountScrollViewportWith(nil, nil,
      ScrollbarVisibility.Always, ScrollbarVisibility.Always, 100.0, 300.0)
    if verticalScrollThumb(nilRoot, out vertical) || nilRoot.ScrollBarAlpha != 0.0F
      || ScrollbarParts.Children(nilRoot).Count != 0 {
        return false
      }

    let shorthandDescriptor = scrollbar(6.0, 12.0, 2.0, 24.0, false)
    let shorthand = Reconciler{ Res: Resolver{} }.Mount(Container{
      Width: 100.0,
      Height: 100.0,
      Overflow: Overflow.Scroll,
      Scrollbar: shorthandDescriptor,
      ScrollbarVisibility: ScrollbarVisibility.Always,
      Container{ Width: 300.0, Height: 300.0, FlexShrink: 0.0 },
    })
    Layout().Calculate(shorthand, 100.0F, 100.0F)
    return shorthand.ScrollbarX == shorthandDescriptor
      && shorthand.ScrollbarY == shorthandDescriptor
      && shorthand.ScrollbarVisibilityX == ScrollbarVisibility.Always
      && shorthand.ScrollbarVisibilityY == ScrollbarVisibility.Always
      && ScrollbarParts.Children(shorthand).Count == 4
  }

  func ThumbDragHitThicknessAndCancellationContract() bool {
    let root = mountScrollViewport(false, ScrollbarVisibility.Always)
    let resolver = Resolver{}
    let input = InputCoordinator()
    input.AfterTreeUpdated(root, resolver, true)
    input.QueuePointerPress(91.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
    input.QueuePointerMove(91.0F, 66.0F, KeyModifiers{})
    input.QueuePointerRelease(91.0F, 66.0F, PointerButton.Primary, KeyModifiers{})
    if !input.Drain(root, resolver, 0.0, nil)
      || root.ScrollY < 174.0F || root.ScrollY > 176.0F
      || root.ScrollTargetY != root.ScrollY {
        return false
      }

    let canceled = mountScrollViewport(false, ScrollbarVisibility.Always)
    input.AfterTreeUpdated(canceled, resolver, true)
    input.QueuePointerPress(91.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(canceled, resolver, 1.0, nil)
    input.QueuePointerCancel(0, PointerDevice.Mouse)
    input.QueuePointerMove(91.0F, 66.0F, KeyModifiers{})
    input.Drain(canceled, resolver, 2.0, nil)
    return canceled.ScrollY == 0.0F && canceled.ScrollTargetY == 0.0F
  }

  func VirtualThumbDragSurvivesRowRetirementContract() bool {
    for deferred in []bool{ false, true } {
      let cell = ScrollbarVirtualDragCell()
      let window = Window{ Root: cell, Size: LayoutSize(75, 60), }
      try {
        window.UpdateTree()
        let root = window.Tree!!
        let row = NodeMount(cell.Rows.Handles[0].AttachedNode())
        var geometry ScrollThumbGeometry
        if !verticalScrollThumb(root, out geometry) { return false }
        let x = geometry.Bounds.X + geometry.Bounds.W / 2.0F
        let start = geometry.Bounds.Y + geometry.Bounds.H / 2.0F
        let travel = geometry.TrackBounds.H - geometry.Bounds.H
        if hitTopmost(root, x, start) != row.Current { return false }

        let input = window.InputForTest
        input.QueuePointerPress(x, start, PointerButton.Primary, KeyModifiers{})
        window.DrainQueuedInputForTest()
        for index in 1 ... 121 {
          input.QueuePointerMove(x, start + travel * float32(index) / 120.0F, KeyModifiers{})
          window.DrainQueuedInputForTest()
          window.UpdateTree(0.01, 0.01, !deferred || index % 3 == 0)
          if index == 60 && (row.Current != nil || root.Retired || root.ScrollY >= geometry.Maximum) {
            return false
          }
        }
        input.QueuePointerRelease(x, start + travel, PointerButton.Primary, KeyModifiers{})
        window.DrainQueuedInputForTest()
        if root.Retired || row.Current != nil || Math.Abs(root.ScrollY - geometry.Maximum) > 0.01F {
          return false
        }
      } finally { window.Close() }
    }
    return true
  }

  func RetiredVirtualRowHoverKeepsCellOwnerContract() bool {
    let parent = RetiredHoverParent()
    let window = Window{ Root: parent, Size: LayoutSize(100, 20), }
    try {
      window.UpdateTree()
      let row = NodeMount(window.Tree!!.Children[0])
      window.PlatformInput.PointerMove(1, PointerDevice.Mouse, 10, 5, KeyModifiers{}, 0)
      window.UpdateTree()
      let before = parent.Builds
      if parent.Enters != 1 || parent.Leaves != 0 || !parent.Handle.JumpTo(0, 40) {
        return false
      }
      window.UpdateTree()
      window.UpdateTree()
      return row.Current == nil && parent.Leaves == 1 && parent.Enters == 2 && parent.Builds == before
    } finally { window.Close() }
  }

  func TrackPagingAndPreventDefaultContract() bool {
    let paged = mountScrollViewport(false, ScrollbarVisibility.Always)
    let resolver = Resolver{}
    let input = InputCoordinator()
    input.AfterTreeUpdated(paged, resolver, true)
    input.QueuePointerPress(96.0F, 80.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(paged, resolver, 0.0, nil)
    if paged.ScrollTargetY != 100.0F || paged.ScrollY != 0.0F {
      return false
    }

    var presses int32
    let prevented = Reconciler{ Res: Resolver{} }.Mount(Container{
      Width: 100.0,
      Height: 100.0,
      OverflowY: Overflow.Scroll,
      ScrollbarY: scrollbar(4.0, 10.0, 2.0, 24.0, false),
      ScrollbarVisibilityY: ScrollbarVisibility.Always,
      OnPointerDown: (e PointerEvent) -> {
        presses++
        e.PreventDefault()
      },
      Container{ Width: 100.0, Height: 300.0, FlexShrink: 0.0 },
    })
    Layout().Calculate(prevented, 100.0F, 100.0F)
    let preventedInput = InputCoordinator()
    let preventedResolver = Resolver{}
    preventedInput.AfterTreeUpdated(prevented, preventedResolver, true)
    preventedInput.QueuePointerPress(96.0F, 80.0F, PointerButton.Primary, KeyModifiers{})
    preventedInput.Drain(prevented, preventedResolver, 0.0, nil)
    return presses == 1 && prevented.ScrollTargetY == 0.0F && prevented.ScrollY == 0.0F
  }

  func AutoHoverAndFadeContract() bool {
    let descriptor = fadingScrollbar()
    let window = Window{ Root: ScrollbarFadeCell(descriptor), Size: LayoutSize(100, 100), }
    window.UpdateTree()
    guard let root = window.Tree else { return false }
    if root.ScrollBarAlpha != 0.0F || ScrollbarParts.ActiveChildren(root).Count != 0 {
      return false
    }

    window.InputForTest.QueuePointerMove(96.0F, 10.0F)
    window.DrainQueuedInputForTest()
    if root.ScrollBarAlpha != 1.0F || ScrollbarParts.ActiveChildren(root).Count != 2 {
      return false
    }
    window.UpdateTree(0.1)
    if root.ScrollBarAlpha != 1.0F { return false }

    window.InputForTest.QueuePointerMove(10.0F, 10.0F)
    window.DrainQueuedInputForTest()
    window.UpdateTree(0.05)
    if root.ScrollBarAlpha != 1.0F { return false }
    window.UpdateTree(0.05)
    if root.ScrollBarAlpha < 0.49F || root.ScrollBarAlpha > 0.51F {
      return false
    }
    window.UpdateTree(0.05)
    if root.ScrollBarAlpha != 0.0F || ScrollbarParts.ActiveChildren(root).Count != 0 {
      return false
    }
    ScrollState.Hover(root, true, true)
    ScrollState.Hover(root, true, false)
    ScrollActivityStates.For(root).Vertical.HideDeadlineTicks = 1.0
    if !ScrollState.HasDemand(root) || !Double.IsPositiveInfinity(ScrollState.DeadlineSeconds(root)) {
      return false
    }
    window.UpdateTree(0.025)
    if root.ScrollBarAlpha < 0.74F || root.ScrollBarAlpha > 0.76F { return false }
    window.UpdateTree(0.1)
    return root.ScrollBarAlpha == 0.0F && !ScrollState.HasDemand(root)
  }

  func SmoothScrollingWindowPolicyContract() bool {
    let window = Window{ Root: ScrollbarFadeCell(fadingScrollbar()), Size: LayoutSize(100, 100), }
    window.UpdateTree()
    guard let root = window.Tree else { return false }
    window.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
    window.DrainQueuedInputForTest()
    if root.ScrollTargetY <= 0.0F || root.ScrollY != 0.0F { return false }
    window.UpdateTree(0.016)
    if root.ScrollY <= 0.0F || root.ScrollY >= root.ScrollTargetY { return false }

    window.SmoothScrolling = false
    window.UpdateTree(0.016)
    if root.ScrollY != root.ScrollTargetY { return false }
    ScrollState.To(root, 0.0F, 0.0F, true)
    window.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
    window.DrainQueuedInputForTest()
    window.UpdateTree(0.016)
    if root.ScrollY <= 0.0F || root.ScrollY != root.ScrollTargetY { return false }

    ScrollState.To(root, 0.0F, 0.0F, true)
    window.SmoothScrolling = true
    window.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
    window.DrainQueuedInputForTest()
    window.UpdateTree(0.016)
    return root.ScrollY > 0.0F && root.ScrollY < root.ScrollTargetY
  }

  func IdleCaretDeadlineAndTouchMomentumContract() bool {
    let caretWindow = Window{ Root: ScrollIdleCaretCell{}, Size: LayoutSize(100, 30), }
    caretWindow.UpdateTree()
    guard let caret = caretWindow.Tree else { return false }
    caretWindow.SchedulerIdleElapsedForTest(0.6)
    if !caretWindow.SchedulerTimedServiceDue(float64(Stopwatch.GetTimestamp())) { return false }
    caretWindow.UpdateTree(0.6, 0.0)
    caretWindow.SchedulerIdleElapsedForTest(0.0)
    if caret.BlinkT != 0.6 || caretWindow.SchedulerTimedServiceDue(float64(Stopwatch.GetTimestamp())) { return false }

    for capture in []bool{ false, true } {
      let cell = ScrollTouchCell{ Capture: capture }
      let window = Window{ Root: cell, Size: LayoutSize(220, 220), }
      window.UpdateTree()
      guard let root = window.Tree else { return false }
      let input = window.InputForTest
      input.QueuePointerPress(1, PointerDevice.Touch, 30.0F, 140.0F,
        PointerButton.Primary, KeyModifiers{})
      window.DrainQueuedInputForTest()
      window.UpdateTree(0.02)
      input.QueuePointerMove(1, PointerDevice.Touch, 30.0F, 120.0F, KeyModifiers{})
      input.QueuePointerMove(1, PointerDevice.Touch, 30.0F, 100.0F, KeyModifiers{})
      window.DrainQueuedInputForTest()
      if capture {
        if root.ScrollY != 0.0F || cell.Cancels != 0 { return false }
        input.QueuePointerCancel(1, PointerDevice.Touch)
        window.DrainQueuedInputForTest()
        continue
      }
      if root.ScrollY != 20.0F || root.ScrollTargetY != 20.0F || cell.Cancels != 1
        || !input.ConsumeScrollRectsDirty() { return false }
      input.QueuePointerRelease(1, PointerDevice.Touch, 30.0F, 100.0F,
        PointerButton.Primary, KeyModifiers{})
      window.DrainQueuedInputForTest()
      window.UpdateTree(0.05)
      if root.ScrollY <= 20.0F || cell.Clicks != 0 { return false }
      let settled = root.ScrollY
      input.QueuePointerPress(2, PointerDevice.Touch, 30.0F, 100.0F,
        PointerButton.Primary, KeyModifiers{})
      input.QueuePointerCancel(2, PointerDevice.Touch)
      window.DrainQueuedInputForTest()
      window.UpdateTree(0.3)
      if root.ScrollY != settled || ScrollState.HasDemand(root) { return false }
      ScrollState.StartMomentum(root, 0.0F, 1000.0F)
      input.Reset(root, Resolver{})
      window.UpdateTree(0.1)
      if root.ScrollY != settled || ScrollState.HasDemand(root) { return false }
      ScrollState.StartMomentum(root, 0.0F, 1000.0F)
      ScrollState.Step(root, 1.0F, 0.1F, true)
      if root.ScrollY != settled || ScrollState.HasDemand(root) { return false }
    }
    return true
  }

  func ReservedGutterAndCoupledAxesContract() bool {
    let horizontal = scrollbar(6.0, 14.0, 4.0, 20.0, true)
    let vertical = scrollbar(8.0, 18.0, 3.0, 20.0, true)
    let root = mountScrollViewportWith(horizontal, vertical,
      ScrollbarVisibility.Always, ScrollbarVisibility.Auto, 95.0, 300.0)
    if scrollViewportWidth(root) != 89.0F || scrollViewportHeight(root) != 90.0F
      || maxScrollX(root) != 6.0F || maxScrollY(root) != 210.0F {
        return false
      }
    var horizontalGeometry ScrollThumbGeometry
    var verticalGeometry ScrollThumbGeometry
    if !horizontalScrollThumb(root, out horizontalGeometry)
      || !verticalScrollThumb(root, out verticalGeometry)
      || horizontalGeometry.TrackBounds.X != 4.0F
      || horizontalGeometry.TrackBounds.Y != 90.0F
      || horizontalGeometry.TrackBounds.W != 81.0F
      || horizontalGeometry.TrackBounds.H != 6.0F
      || verticalGeometry.TrackBounds.X != 89.0F
      || verticalGeometry.TrackBounds.Y != 3.0F
      || verticalGeometry.TrackBounds.W != 8.0F
      || verticalGeometry.TrackBounds.H != 84.0F {
        return false
      }
    if scrollViewportWidth(root) != 89.0F { return false }
    let hiddenRoot = mountScrollViewportWith(horizontal, vertical,
      ScrollbarVisibility.Always, ScrollbarVisibility.Hidden, 300.0, 300.0)
    if scrollViewportWidth(hiddenRoot) != 100.0F || maxScrollX(hiddenRoot) != 200.0F
      || !horizontalScrollThumb(hiddenRoot, out horizontalGeometry)
      || horizontalGeometry.TrackBounds.W != 92.0F
      || verticalScrollThumb(hiddenRoot, out verticalGeometry) {
        return false
      }
    let paddedBar = scrollbar(8.0, 18.0, 4.0, 20.0, true)
    let padded = Reconciler{ Res: Resolver{} }.Mount(Container{
      Width: 100.0,
      Height: 100.0,
      Padding: Edges{ Right: 14.0 },
      OverflowY: Overflow.Scroll,
      ScrollbarY: paddedBar,
      ScrollbarVisibilityY: ScrollbarVisibility.Always,
      Container{ Width: 86.0, Height: 300.0, FlexShrink: 0.0 },
    })
    Layout().Calculate(padded, 100.0F, 100.0F)
    if scrollViewportWidth(padded) != 86.0F
      || !verticalScrollThumb(padded, out verticalGeometry)
      || verticalGeometry.TrackBounds.X != 88.0F
      || verticalGeometry.TrackBounds.X + verticalGeometry.TrackBounds.W != 96.0F {
        return false
      }
    return true
  }

  func EditorScrollExtentDoesNotInventOppositeAxisOverflow() bool {
    var horizontal ScrollThumbGeometry
    var vertical ScrollThumbGeometry
    using let shortController = TextEditorController(TextDocument("abc"))
    let shortNode = InputFixtureDriver(ScrollbarEditorCell(shortController), 100, 100).Window.Tree!!
    if maxScrollX(shortNode) != 0.0F || maxScrollY(shortNode) != 0.0F
      || horizontalScrollThumb(shortNode, out horizontal)
      || verticalScrollThumb(shortNode, out vertical) { return false }

    using let paddedController = TextEditorController(TextDocument("WWWW"))
    let paddedNode = InputFixtureDriver(ScrollbarEditorCell(paddedController, true), 100, 100).Window.Tree!!
    let paddedWidth = paddedNode.EditorState!!.Layout!!.ContentWidth
    let paddedViewport = BoxGeometry.ContentWidth(paddedNode)
    if paddedWidth >= paddedViewport || paddedWidth + paddedNode.Rect.W - paddedViewport <= paddedViewport
      || maxScrollX(paddedNode) != 0.0F || maxScrollY(paddedNode) != 0.0F
      || horizontalScrollThumb(paddedNode, out horizontal)
      || verticalScrollThumb(paddedNode, out vertical) { return false }

    using let wideController = TextEditorController(TextDocument("WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"))
    let wideNode = InputFixtureDriver(ScrollbarEditorCell(wideController), 100, 100).Window.Tree!!
    if maxScrollX(wideNode) <= 0.0F || maxScrollY(wideNode) != 0.0F
      || !horizontalScrollThumb(wideNode, out horizontal)
      || verticalScrollThumb(wideNode, out vertical) { return false }

    let tallText = StringBuilder()
    for i in 0 ... 100 { tallText.Append("x\n") }
    using let tallController = TextEditorController(TextDocument(tallText.ToString()))
    let tallNode = InputFixtureDriver(ScrollbarEditorCell(tallController), 100, 100).Window.Tree!!
    return maxScrollX(tallNode) == 0.0F && maxScrollY(tallNode) > 0.0F
      && !horizontalScrollThumb(tallNode, out horizontal)
      && verticalScrollThumb(tallNode, out vertical)
  }

  func PaddedChildExtentUsesContentOrigin() bool {
    let fitting = Reconciler{ Res: Resolver{} }.Mount(Container{
      Width: 240.0,
      Height: 38.0,
      BorderWidth: 1.0,
      Padding: 4.0,
      Overflow: Overflow.Scroll,
      ScrollbarY: scrollbar(6.0, 10.0, 2.0, 20.0, true),
      Container{ Width: 230.0, Height: 28.0, FlexShrink: 0.0 },
    })
    Layout().Calculate(fitting, 240.0F, 38.0F)
    if fitting.ContentW != 230.0F || fitting.ContentH != 28.0F
      || maxScrollX(fitting) != 0.0F || maxScrollY(fitting) != 0.0F
      || verticalScrollbarGutter(fitting) != 0.0F || scrollViewportWidth(fitting) != 230.0F {
        return false
      }

    let overflowing = Reconciler{ Res: Resolver{} }.Mount(Container{
      Width: 240.0,
      Height: 38.0,
      BorderWidth: 1.0,
      Padding: 4.0,
      Overflow: Overflow.Scroll,
      Container{ Width: 250.0, Height: 40.0, FlexShrink: 0.0 },
    })
    Layout().Calculate(overflowing, 240.0F, 38.0F)
    return overflowing.ContentW == 250.0F && overflowing.ContentH == 40.0F
      && maxScrollX(overflowing) == 20.0F && maxScrollY(overflowing) == 12.0F
  }

  func PaddedEditorCanRevealTheEndCaret() bool {
    let document = TextDocument("WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW")
    using let controller = TextEditorController(document)
    let node = InputFixtureDriver(ScrollbarEditorCell(controller, true, false), 100, 100).Window.Tree!!
    let end = TextPosition{ Offset: document.Length, Affinity: TextAffinity.Downstream }
    TextEditorLayouts.FollowCaret(node, end)
    let caret = TextEditorLayouts.CaretRect(node, end)
    let right = BoxGeometry.ContentLeft(node) - node.Rect.X + scrollViewportWidth(node)
    if caret.X + caret.W > right + 0.01F { return false }

    using let plainController = TextEditorController(TextDocument("WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"))
    let plainNode = InputFixtureDriver(ScrollbarEditorCell(plainController, false, false), 100, 100).Window.Tree!!
    TextEditorLayouts.FollowCaret(plainNode, end)
    let plainCaret = TextEditorLayouts.CaretRect(plainNode, end)
    let plainRight = BoxGeometry.ContentLeft(plainNode) - plainNode.Rect.X + scrollViewportWidth(plainNode)
    return plainCaret.X + plainCaret.W <= plainRight + 0.01F
  }

  func MountedPartHandleAndCallbackContract() bool {
    let trackHandle = ElementHandle{}
    let thumbHandle = ElementHandle{}
    var trackPresses int32
    var thumbPresses int32
    let descriptor = Scrollbar{
      Thickness: 4.0,
      HitThickness: 10.0,
      Inset: 2.0,
      MinThumbLength: 24.0,
      Track: Container{
        Handle: trackHandle,
        OnPointerDown: (e PointerEvent) -> {
          trackPresses++
          e.PreventDefault()
        },
      },
      Thumb: Container{
        Handle: thumbHandle,
        OnPointerDown: (e PointerEvent) -> thumbPresses++,
      },
    }
    let root = mountScrollViewportWith(nil, descriptor,
      ScrollbarVisibility.Auto, ScrollbarVisibility.Always, 100.0, 300.0)
    guard let track = trackHandle.AttachedNode(), let thumb = thumbHandle.AttachedNode() else {
      return false
    }
    if track.Parent != root || thumb.Parent != root || track == thumb
      || root.Children.Count != 1 || ScrollbarParts.Children(root).Count != 2
      || !trackHandle.IsMounted || !thumbHandle.IsMounted {
        return false
      }

    let resolver = Resolver{}
    let input = InputCoordinator()
    input.AfterTreeUpdated(root, resolver, true)
    input.QueuePointerPress(96.0F, 80.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(root, resolver, 0.0, nil)
    input.QueuePointerRelease(96.0F, 80.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(root, resolver, 0.0, nil)
    if trackPresses != 1 || root.ScrollTargetY != 0.0F { return false }

    input.QueuePointerPress(96.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
    input.QueuePointerMove(96.0F, 66.0F, KeyModifiers{})
    input.QueuePointerRelease(96.0F, 66.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(root, resolver, 1.0, nil)
    return thumbPresses == 1 && root.ScrollY > 0.0F
  }

  func HoverPartsRemainOwnedByTheirWindow() bool {
    let handle = ElementHandle{}
    let first = Window{ Root: ScrollbarHoverCell(handle), Size: LayoutSize(100, 100), }
    let otherRoot = Cell{}
    let other = Window{ Root: otherRoot, Size: LayoutSize(100, 100), }
    try {
      first.UpdateTree()
      other.UpdateTree()
      first.PlatformInput.PointerMove(1L, PointerDevice.Mouse, 10.0F, 10.0F, KeyModifiers{}, 0.0F)
      otherRoot.Rebuild()
      other.UpdateTree()
      if handle.IsMounted { return false }
      first.UpdateTree()
      if !handle.IsMounted || handle.AttachedWindow() != first { return false }
      first.PlatformInput.PointerMove(1L, PointerDevice.Mouse, -10.0F, -10.0F, KeyModifiers{}, 0.0F)
      first.UpdateTree()
      return !handle.IsMounted
    } finally {
      first.Close()
      other.Close()
    }
  }

  func ThumbHoverCoversScrollbarAndNarrowsInTrack() bool {
    let track = ElementHandle{}
    let thumb = ElementHandle{}
    let window = Window{ Root: ThinThumbCell(track, thumb), Size: LayoutSize(100, 100), }
    try {
      window.UpdateTree()
      guard let trackNode = track.AttachedNode(), let thumbNode = thumb.AttachedNode() else { return false }
      if thumbNode.Rect.X != 94.0F || thumbNode.Rect.W != 4.0F || thumbNode.Hovered { return false }
      window.PlatformInput.PointerMove(1L, PointerDevice.Mouse, 96.0F, 90.0F, KeyModifiers{}, 0.0F)
      window.UpdateTree()
      if !trackNode.Hovered || !thumbNode.Hovered
        || thumbNode.Rect.X != 92.0F || thumbNode.Rect.W != 8.0F { return false }
      window.PlatformInput.PointerMove(1L, PointerDevice.Mouse, 96.0F, 10.0F, KeyModifiers{}, 0.0F)
      window.UpdateTree()
      if !trackNode.Hovered || !thumbNode.Hovered { return false }
      window.PlatformInput.PointerMove(1L, PointerDevice.Mouse, 40.0F, 10.0F, KeyModifiers{}, 0.0F)
      window.UpdateTree()
      return !trackNode.Hovered && !thumbNode.Hovered && thumbNode.Rect.W == 4.0F
    } finally {
      window.Close()
    }
  }

  func PartDisposalContinuesAfterCallbackFailure() bool {
    RetirementDisposableCell.Reset()
    let descriptor = Scrollbar{
      Track: Container(){ Cell.Mount[string, RetirementDisposableCell]("first", "first"), },
      Thumb: Container(){ Cell.Mount[string, RetirementDisposableCell]("later", "later"), },
    }
    let window = Window{ Root: ScrollbarFadeCell(descriptor), Size: LayoutSize(100, 100), }
    window.UpdateTree()
    guard let root = window.Tree else { return false }
    var threw bool
    try { window.Close() }
    catch (error InvalidOperationException) { threw = error.Message == "retire-first" }
    return threw && RetirementDisposableCell.FirstDisposals == 1
      && RetirementDisposableCell.LaterDisposals == 1 && ScrollbarParts.Children(root).Count == 0
      && ScrollbarParts.LayoutRootForTest() == nil
  }

  func WarmDragBytes() int64 {
    let root = mountScrollViewport(false, ScrollbarVisibility.Always)
    let resolver = Resolver{}
    let input = InputCoordinator()
    input.AfterTreeUpdated(root, resolver, true)
    input.QueuePointerPress(96.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(root, resolver, 0.0, nil)
    for i in 0 ... 32 {
      let y = (i & 1) == 0 ? 40.0F : 70.0F
      input.QueuePointerMove(96.0F, y, KeyModifiers{})
      input.Drain(root, resolver, 0.0, nil)
      input.ConsumeScrollRectsDirty()
    }
    let before = GC.GetAllocatedBytesForCurrentThread()
    for i in 0 ... 256 {
      let y = (i & 1) == 0 ? 40.0F : 70.0F
      input.QueuePointerMove(96.0F, y, KeyModifiers{})
      input.Drain(root, resolver, 0.0, nil)
      input.ConsumeScrollRectsDirty()
    }
    let allocated = GC.GetAllocatedBytesForCurrentThread() - before
    input.QueuePointerRelease(96.0F, 70.0F, PointerButton.Primary, KeyModifiers{})
    input.Drain(root, resolver, 0.0, nil)
    return allocated
  }

  func PublicMetricsAndJumpContract() bool {
    let handle = ElementHandle{}
    let cell = ScrollbarPublicCell(handle)
    let window = Window{ Root: cell, Size: LayoutSize(100, 100), }
    var latest ElementMetrics
    handle.MetricsChanged += func(metrics ElementMetrics) { latest = metrics }
    window.UpdateTree()
    let scrollRangeValue = handle.ScrollRange
    if scrollRangeValue.X != 0.0 || scrollRangeValue.Y != 200.0
      || latest.ScrollRange.X != 0.0 || latest.ScrollRange.Y != 200.0 {
        return false
      }
    if !handle.JumpTo(0.0, 125.0) { return false }
    window.UpdateTree()
    if handle.ScrollOffset.Y != 125.0 || latest.ScrollOffset.Y != 125.0 { return false }
    if handle.ScrollTo(0.0, 200.0) == false { return false }
    window.UpdateTree(1.0)
    return if handle.ScrollOffset.Y != 200.0 { false } else { !window.UpdateTree(2.0) }
  }

  func WheelPrecisionPreciseVsDiscreteContract() bool {
    let previousMac = InputPolicy.Mac
    InputPolicy.Mac = true
    try {
      let root = mountScrollViewport(false, ScrollbarVisibility.Always)
      let resolver = Resolver{}
      let input = InputCoordinator()
      input.AfterTreeUpdated(root, resolver, true)
      input.QueuePointerWheel(50.0F, 50.0F, 0.0F, -2.5F, KeyModifiers{}, WheelPrecision.Precise)
      let consumedPrecise = input.Drain(root, resolver, 0.0, nil)
      let preciseDirty = input.ConsumeScrollRectsDirty()
      if !consumedPrecise || !preciseDirty || MathF.Abs(root.ScrollY - 25.0F) > 0.01F
        || root.ScrollY != root.ScrollTargetY {
        return false
      }
      input.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F, KeyModifiers{}, WheelPrecision.Discrete)
      let consumedDiscrete = input.Drain(root, resolver, 0.0, nil)
      let discreteDirty = input.ConsumeScrollRectsDirty()
      if !consumedDiscrete || discreteDirty { return false }
      let expectedTarget = 25.0F + MathF.Min(96.0F, 100.0F)
      return MathF.Abs(root.ScrollTargetY - expectedTarget) < 0.01F && root.ScrollY == 25.0F
    } finally {
      InputPolicy.Mac = previousMac
    }
  }

  private func mountScrollViewport(horizontal bool, visibility ScrollbarVisibility) Node {
    let descriptor = scrollbar(4.0, 10.0, 2.0, 24.0, false)
    return mountScrollViewportWith(
      horizontal ? descriptor : nil,
      horizontal ? nil : descriptor,
      horizontal ? visibility : ScrollbarVisibility.Auto,
      horizontal ? ScrollbarVisibility.Auto : visibility,
      horizontal ? 300.0 : 100.0,
      horizontal ? 100.0 : 300.0)
  }

  private func mountScrollViewportWith(descriptorX Scrollbar?, descriptorY Scrollbar?,
    visibilityX ScrollbarVisibility, visibilityY ScrollbarVisibility,
    contentWidth float64, contentHeight float64) Node{
      let viewport = Container{
        Width: 100.0,
        Height: 100.0,
        OverflowX: descriptorX != nil ? Overflow.Scroll : Overflow.Hidden,
        OverflowY: descriptorY != nil ? Overflow.Scroll : Overflow.Hidden,
        ScrollbarX: descriptorX,
        ScrollbarY: descriptorY,
        ScrollbarVisibilityX: visibilityX,
        ScrollbarVisibilityY: visibilityY,
        Container{
          Width: contentWidth,
          Height: contentHeight,
          FlexShrink: 0.0,
        },
      }
      let root = Reconciler{ Res: Resolver{} }.Mount(viewport)
      Layout().Calculate(root, 100.0F, 100.0F)
      return root
    }

  private func scrollbar(thickness float64, hitThickness float64, inset float64,
    minThumbLength float64, reserveSpace bool) Scrollbar ->
    Scrollbar{
      Thickness: thickness,
      HitThickness: hitThickness,
      Inset: inset,
      MinThumbLength: minThumbLength,
      HideDelayMs: 1000.0,
      FadeMs: 250.0,
      ReserveSpace: reserveSpace,
      Track: Container{ BackgroundColor: Color.Rgb(20, 30, 40) },
      Thumb: Container{ BackgroundColor: Color.Rgb(40, 50, 60) },
    }

  private func fadingScrollbar() Scrollbar ->
    Scrollbar{
      Thickness: 4.0,
      HitThickness: 10.0,
      Inset: 2.0,
      MinThumbLength: 24.0,
      HideDelayMs: 50.0,
      FadeMs: 100.0,
      Track: Container{ BackgroundColor: Color.Rgb(20, 30, 40) },
      Thumb: Container{ BackgroundColor: Color.Rgb(40, 50, 60) },
    }
}

internal class ScrollbarEditorCell(controller TextEditorController, padded bool = false,
  readOnly bool = true) : Cell {
  override func Build() Blob -> TextEditor(){ Controller = controller,
    Width = 100,
    Height = 100,
    Padding = if padded { Edges{Left: 10, Right: 10, Top: 10, Bottom: 10} } else { Edges{} },
    BorderWidth = if padded { Edges{Left: 2, Right: 2, Top: 2, Bottom: 2} } else { Edges{} },
    ReadOnly = readOnly,
    TextWrap = TextWrap.NoWrap,
    OverflowX = Overflow.Scroll,
    OverflowY = Overflow.Scroll,
    ScrollbarX = Scrollbar{Thickness: 6, Inset: 2, ReserveSpace: true,
      Track: Container{}, Thumb: Container{}},
    ScrollbarY = Scrollbar{Thickness: 6, Inset: 2, ReserveSpace: true,
      Track: Container{}, Thumb: Container{}},
    ScrollbarVisibilityX = ScrollbarVisibility.Always,
    ScrollbarVisibilityY = ScrollbarVisibility.Always,
  }
}

internal partial class ScrollbarParts {
  shared {
    internal func LayoutRootForTest() Node? -> nil
  }
}

public partial class Window {
  internal func SchedulerIdleElapsedForTest(elapsed float64) {
    schedulerLastTicks = float64(Stopwatch.GetTimestamp()) - elapsed * float64(Stopwatch.Frequency)
  }
}

internal class ScrollIdleCaretCell : Cell {
  override func Build() Blob -> TextEntry{ Value: "caret", AutoFocus: true, Width: 100, Height: 30 }
}

internal class ScrollTouchCell : Cell {
  internal prop Capture bool { get; init; }
  internal var Cancels int32
  internal var Clicks int32

  override func Build() Blob -> Container{
    Width: 100, Height: 100, OverflowY: Overflow.Scroll,
    Transform: PanelTransform{ Scale: 2 },
    TransformOriginX: Percent(0), TransformOriginY: Percent(0),
    OnPointerDown: (e PointerEvent) -> { if Capture { e.Capture() } },
    OnPointerCancel: (e PointerEvent) -> { Cancels++ },
    OnClick: () -> { Clicks++ },
    Container{ Width: 100, Height: 300, FlexShrink: 0 },
  }
}

internal class ScrollbarPublicCell(handle ElementHandle) : Cell {
  override func Build() Blob -> Container{
    Width: 100.0,
    Height: 100.0,
    Handle: handle,
    OverflowY: Overflow.Scroll,
    ScrollbarVisibilityY: ScrollbarVisibility.Always,
    ScrollbarY: Scrollbar{
      Thickness: 4.0,
      HitThickness: 10.0,
      Inset: 2.0,
      MinThumbLength: 24.0,
      HideDelayMs: 1000.0,
      FadeMs: 250.0,
      ReserveSpace: false,
      Track: Container{ BackgroundColor: Color.Rgb(20, 30, 40) },
      Thumb: Container{ BackgroundColor: Color.Rgb(40, 50, 60) },
    },
    Container{ Width: 100.0, Height: 300.0, FlexShrink: 0.0 },
  }
}

internal class ScrollbarFadeCell(descriptor Scrollbar) : Cell {
  override func Build() Blob -> Container{
    Width: 100.0,
    Height: 100.0,
    OverflowY: Overflow.Scroll,
    ScrollbarY: descriptor,
    ScrollbarVisibilityY: ScrollbarVisibility.Auto,
    Container{ Width: 100.0, Height: 300.0, FlexShrink: 0.0 },
  }
}

internal class ScrollbarHoverCell(handle ElementHandle) : Cell {
  override func Build() Blob -> Container{
    Width: 100, Height: 100, OverflowY: Overflow.Scroll,
    ScrollbarVisibilityY: ScrollbarVisibility.Always,
    HoverStyle: Style{ ScrollbarY: Scrollbar{ Thumb: Container{ Handle: handle } } },
    Container{ Width: 100, Height: 300, FlexShrink: 0 },
  }
}

internal class ThinThumbCell(track ElementHandle, thumb ElementHandle) : Cell {
  override func Build() Blob -> Container{
    Width: 100, Height: 100, OverflowY: Overflow.Scroll,
    ScrollbarVisibilityY: ScrollbarVisibility.Always,
    ScrollbarY: Scrollbar{
      Thickness: 8, Inset: 0,
      Track: Container{ Handle: track, HoverStyle: Style{ BackgroundColor: Color.Rgb(20, 30, 40) } },
      Thumb: Container{ Handle: thumb, Width: 4, HoverStyle: Style{ Width: 8 } },
    },
    Container{ Width: 100, Height: 300, FlexShrink: 0 },
  }
}

internal class ScrollbarDescriptorSwitchCell : Cell {
  internal let Viewport ElementHandle = ElementHandle{}
  internal var Visibility ScrollbarVisibility = ScrollbarVisibility.Always
  internal var Descriptor Scrollbar? = Scrollbar{ Thumb: Container{} }
  private let source ScrollbarDescriptorSwitchSource = ScrollbarDescriptorSwitchSource()

  override func Build() Blob -> Virtual(){Source = source,
    Handle = Viewport, Width = 200, Height = 160,
    ScrollbarY = Descriptor, ScrollbarVisibilityY = Visibility,
  }
}

internal class ScrollbarDescriptorSwitchSource : VirtualState, VirtualSource {
  public func State(current VirtualState?) VirtualState -> this

  public override func NeedsRealize(viewport VirtualViewport) bool -> false

  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    for index in 0 ... 5 {
      output.Add(VirtualItem{
        Key: "row-$index", Index: index, Y: float64(index) * 32.0, Width: 200, Height: 32,
        Content: Container{ Key: "row-$index" },
      })
    }
    output.ContentSize = LayoutSize(200, 3200)
    output.ItemCount = 100
  }
}

internal class ScrollbarVirtualDragCell : Cell {
  internal let Rows VirtualFixtureCell = VirtualFixtureCell(50)

  override func Build() Blob -> Virtual(){Source = VirtualFixtureSource(Rows),
    Width = 75, Height = 60,
    ScrollbarY = Scrollbar{ Thickness: 4, Inset: 0, MinThumbLength: 24, Thumb: Container{} },
    ScrollbarVisibilityY = ScrollbarVisibility.Always,
  }
}

internal class RetiredHoverParent : Cell, VirtualSource {
  internal let Handle ElementHandle = ElementHandle()
  internal var Builds int32
  internal var Enters int32
  internal var Leaves int32

  override func Build() Blob {
    Builds++
    return Virtual(){Source = this, Handle = Handle, Width = 100, Height = 20 }
  }

  public func State(current VirtualState?) VirtualState -> current ?? RetiredHoverRows(this)
}

internal class RetiredHoverRows(parent RetiredHoverParent) : VirtualState {
  private var offset float64 = -1

  public override func NeedsRealize(viewport VirtualViewport) bool -> offset != viewport.ScrollOffset.Y

  public override func Realize(viewport VirtualViewport, output VirtualOutput) {
    offset = viewport.ScrollOffset.Y
    let index = int32(offset / 20)
    output.Add(VirtualItem{ Key: index.ToString(), Index: index, Y: float64(index * 20),
      Width: 100, Height: 20,
      Content: Cell.Mount[RetiredHoverParent, RetiredHoverRow](index.ToString(), parent),
    })
    output.ContentSize = LayoutSize(100, 20000)
    output.ItemCount = 1000
  }
}

internal class RetiredHoverRow : Cell[RetiredHoverParent] {
  protected override func Build(parent RetiredHoverParent) Blob -> Container{
    Width: 100, Height: 20,
    OnPointerEnter: e -> { parent.Enters++ },
    OnPointerLeave: e -> { parent.Leaves++ },
  }
}
