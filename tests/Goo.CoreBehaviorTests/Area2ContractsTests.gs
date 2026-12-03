import Goo
import System
import System.Collections.Generic
import Xunit

private class Area2ScrollCell : Cell {
  internal let Scroller ElementHandle = ElementHandle()
  internal let Plain ElementHandle = ElementHandle()

  public override func Build() Blob {
    let items = Column{ Handle: Scroller, Width: 200, Height: 100, OverflowY: Overflow.Scroll }
    for i in 0 ... 20 {
      items.Children.Add(Container{ Height: 25, Children: []Blob{ Text("Item " + i.ToString()) } })
    }
    return Column{
      Width: 200, Height: 150,
      Children: []Blob{
        items,
        Container{ Handle: Plain, Height: 30 },
      },
    }
  }
}

private class Area2A11yNestedCell : Cell {
  internal let Outer ElementHandle = ElementHandle()
  internal let Inner ElementHandle = ElementHandle()
  internal let Doc TextDocument = TextDocument("line one\nline two\nline three\nline four\nline five")
  internal let Controller TextEditorController

  public init() {
    Controller = TextEditorController(Doc)
  }

  public override func Build() Blob {
    let inner = Column{
      Handle: Inner,
      Width: 220,
      Height: 110,
      OverflowY: Overflow.Scroll,
      ScrollbarY: Scrollbar{ Thickness: 12 },
      ScrollbarVisibilityY: ScrollbarVisibility.Always,
    }
    for i in 0 ... 16 {
      inner.Children.Add(Container{
        Height: 24,
        Focusable: true,
        Accessibility: Accessibility{ Role: AccessibilityRole.Button, Name: "Row " + i.ToString() },
        Children: []Blob{ Text("Row " + i.ToString()) },
      })
    }
    return Column{
      Handle: Outer,
      Width: 260,
      Height: 200,
      OverflowY: Overflow.Scroll,
      ScrollbarY: Scrollbar{ Thickness: 10 },
      ScrollbarVisibilityY: ScrollbarVisibility.Always,
      Children: []Blob{
        Container{ Height: 35, Accessibility: Accessibility{ Role: AccessibilityRole.Heading, Name: "Header", Level: 1 } },
        inner,
        TextEditor{ Controller: Controller, Width: 220, Height: 70 },
        Container{ Height: 120, Accessibility: Accessibility{ Role: AccessibilityRole.Button, Name: "Footer" } },
      },
    }
  }
}

private class Area2CaptureAdapter : AccessibilityAdapter {
  internal var Tree AccessibilityTree?
  public func Update(tree AccessibilityTree) { Tree = tree }
}

private struct Area2NullRef[T] {
  internal var Value T
}

class Area2ContractsTests {
  @Fact
  func DxConstructorsAndHelpersWork() {
    // DX-1: TextCommand convenience ctor + Insert factory
    let moveRight = TextCommand(TextCommandKind.MoveRight)
    Assert.Equal(TextCommandKind.MoveRight, moveRight.Kind)
    Assert.Equal("", moveRight.Text)
    Assert.False(moveRight.ExtendSelection)

    let moveLeftExtend = TextCommand(TextCommandKind.MoveLeft, true)
    Assert.True(moveLeftExtend.ExtendSelection)

    let insert = TextCommand.Insert("hello")
    Assert.Equal(TextCommandKind.Insert, insert.Kind)
    Assert.Equal("hello", insert.Text)
    Assert.Throws[ArgumentNullException](() -> { let _ = TextCommand.Insert(Area2NullRef[string]{}.Value) })

    let doc = TextDocument("")
    using let controller = TextEditorController(doc)
    Assert.True(controller.Execute(insert))
    Assert.Equal("hello", doc.GetText())
    Assert.True(controller.Execute(moveLeftExtend))
    Assert.Equal(4, controller.Selection.Active.Offset)
    Assert.Equal(5, controller.Selection.Anchor.Offset)

    // DX-2: KeyBinding unmodified ctor
    var invoked = false
    let binding = KeyBinding(Key.Escape, () -> { invoked = true })
    Assert.Equal(Key.Escape, binding.Key)
    Assert.Equal(KeyModifiers.None, binding.Modifiers)
    binding.OnPress?.Invoke()
    Assert.True(invoked)

    // DX-3: ElementHandle.ScrollBy
    let unmounted = ElementHandle()
    Assert.False(unmounted.ScrollBy(0.0, 10.0))
    let cell = Area2ScrollCell()
    let win = Window{ Root: cell, Size: LayoutSize(200, 150) }
    try {
      win.UpdateTree()
      Assert.False(cell.Plain.ScrollBy(0.0, 20.0))
      Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = cell.Scroller.ScrollBy(Double.NaN, 0.0) })
      Assert.Throws[ArgumentOutOfRangeException](() -> { let _ = cell.Scroller.ScrollBy(0.0, Double.PositiveInfinity) })
      Assert.True(cell.Scroller.ScrollBy(0.0, 60.0))
      Assert.True(cell.Scroller.ScrollBy(0.0, -20.0))
      for _ in 0 ... 40 { win.UpdateTree(0.05) }
      Assert.True(Math.Abs(cell.Scroller.ScrollOffset.Y - 40.0) < 1.0)
    } finally {
      win.Close()
    }

    // DX-4: ElementRect ctor, Right, Bottom, Contains
    let rect = ElementRect(10.0, 20.0, 30.0, 40.0)
    Assert.Equal(10.0, rect.X)
    Assert.Equal(20.0, rect.Y)
    Assert.Equal(30.0, rect.Width)
    Assert.Equal(40.0, rect.Height)
    Assert.Equal(40.0, rect.Right)
    Assert.Equal(60.0, rect.Bottom)
    Assert.True(rect.Contains(Point{ X: 10.0, Y: 20.0 }))
    Assert.True(rect.Contains(Point{ X: 39.9, Y: 59.9 }))
    Assert.False(rect.Contains(Point{ X: 40.0, Y: 20.0 }))
    Assert.False(rect.Contains(Point{ X: 10.0, Y: 60.0 }))
    Assert.False(rect.Contains(Point{ X: 9.9, Y: 20.0 }))
    Assert.False(ElementRect{}.Contains(Point{ X: 0.0, Y: 0.0 }))
  }

  @Fact
  func AccessibilityTopDownBoundsMatchTransformGeometry() {
    let cell = Area2A11yNestedCell()
    let adapter = Area2CaptureAdapter()
    let win = Window{ Root: cell, Size: LayoutSize(260, 200), UiScale: 1.25 }
    win.AccessibilityAdapter = adapter
    try {
      win.UpdateTree()
      cell.Outer.JumpTo(0.0, 27.0)
      cell.Inner.JumpTo(0.0, 73.0)
      win.UpdateTree(0.016)
      guard let root = adapter.Tree?.Root else {
        Assert.Fail("Expected published accessibility tree root")
        return
      }
      let manager = win.CaptureDiagnosticsAccessibility(win.Tree)
      var checkedCount int32 = 0
      verifyAccessibilityBounds(root, manager, win.Size.Width, win.Size.Height, &checkedCount)
      Assert.True(checkedCount >= 18)
    } finally {
      cell.Controller.Dispose()
      win.Close()
    }
  }

  private func verifyAccessibilityBounds(node AccessibilityNode, manager AccessibilityManager,
    width float64, height float64, ref count int32) {
    if let treeNode = manager.NodeFor(node.Id) {
      count++
      let expectedBounds = ElementHandles.BorderBox(treeNode)
      Assert.Equal(expectedBounds.X, node.Bounds.X, 4)
      Assert.Equal(expectedBounds.Y, node.Bounds.Y, 4)
      Assert.Equal(expectedBounds.Width, node.Bounds.Width, 4)
      Assert.Equal(expectedBounds.Height, node.Bounds.Height, 4)
      let expectedVisible = TransformGeometry.VisibleBoundsToWindow(treeNode, expectedBounds, width, height)
      Assert.Equal(expectedVisible == nil, node.VisibleBounds == nil)
      if let exp = expectedVisible, let act = node.VisibleBounds {
        Assert.Equal(exp.X, act.X, 4)
        Assert.Equal(exp.Y, act.Y, 4)
        Assert.Equal(exp.Width, act.Width, 4)
        Assert.Equal(exp.Height, act.Height, 4)
      }
    }
    for child in node.Children {
      verifyAccessibilityBounds(child, manager, width, height, &count)
    }
  }

  @Fact
  func TextSelectionRangesWordDocumentMatchesFullString() {
    let sample = "alpha_one, two  three\nfour-five\r\ncafe\u0301 😀 👨‍👩‍👧‍👦 end\rlast\r\n"
    let doc = TextDocument(sample)
    for offset in 0 ... doc.Length + 1 {
      let expected = TextSelectionRanges.Word(sample, offset)
      let actual = TextSelectionRanges.Word(doc, offset)
      Assert.Equal(expected.Start, actual.Start)
      Assert.Equal(expected.Length, actual.Length)
    }
    let empty = TextDocument("")
    Assert.Equal(TextRange{}, TextSelectionRanges.Word(empty, 0))
  }

  @Fact
  func TextDocumentCommitUndoGroupRespectsHistoryLimit() {
    let doc = TextDocument("")
    for i in 0 ... 1005 {
      doc.BeginUndoGroup()
      doc.Apply(TextChange{ Range: TextRange{ Start: doc.Length, Length: 0 }, InsertedText: "a" })
      doc.EndUndoGroup()
    }
    var undone int32 = 0
    while doc.Undo() { undone++ }
    Assert.Equal(1000, undone)
  }
}
