package Goo.CoreBehaviorTests

import Goo
import Goo.Embedding
import Goo.RichText
import System
import System.Collections.Generic
import Xunit

class ContentContractTests {
    @Fact
    func EllipsisFitsResolvedInlineTypography() {
        for limit in[]int32{0, 1} {
            let resolver = Goo.Resolver()
            let node = Reconciler(){Res = resolver}.Mount(
                Text{
                    Content: "MMMM",
                    FontFamily: "DejaVu Sans",
                    FontSize: 10,
                    TextWrap: limit == 0 ? TextWrap.NoWrap : TextWrap.Wrap,
                    TextTrimming: TextTrimming.Ellipsis,
                    TextMaxLines: limit,
                    StyleRanges: []TextStyleRange{TextStyleRange(TextRange(0, 4), Style{FontSize: 60})}
                }
            )
            resolver.FlushEffects()
            try {
                let layout = TextLayouts.For(node, 100f)
                Console.WriteLine(
                    "maxLines=" + limit.ToString() + ", text=" + layout.Lines[0].Content
                    + ", width=" + layout.Width.ToString()
                )
                Assert.Single(layout.Lines)
                Assert.EndsWith("…", layout.Lines[0].Content)
                Assert.InRange(layout.Width, 0f, 100f)
            } finally {
                TextLayouts.Dispose(node)
            }
        }
    }

    @Fact
    func ClipboardDisposalRestoresOnlyItsOwnCommandHandler() {
        let owner = Window()
        try {
            using let controller = TextEditorController(TextDocument("abc"))
            using let layer = TextPresentationLayer(controller.Document)
            let previous Func[TextCommand, bool] = _ -> false
            controller.OnCommand = previous
            let clipboard = RichTextClipboard(owner, controller, layer)
            clipboard.Dispose()
            Assert.Same(previous, controller.OnCommand)
            clipboard.Dispose()
            Assert.Same(previous, controller.OnCommand)
            let replacement Func[TextCommand, bool] = _ -> false
            let second = RichTextClipboard(owner, controller, layer)
            controller.OnCommand = replacement
            second.Dispose()
            Assert.Same(replacement, controller.OnCommand)
        } finally {
            owner.Close()
        }
    }

    @Fact
    func SelectableTextLeavesUnhandledKeysToAncestorBindings() {
        let handle = ElementHandle()
        var bindings = 0
        var callbacks = 0
        let window = Window{
            Root: BuildCell(
                () -> Container{
                    OnKeyDown: (e KeyEvent) -> {
                        callbacks++
                        if e.Is(Key.Escape) || e.Is(Key.Z, KeyModifiers.Primary) || e.Is(Key.Enter) || e.Is(
                            Key.Delete
                        ) {
                            bindings++
                            return true
                        }
                        return false
                    },
                    Children: []Blob{Text{Content: "selectable", Selectable: true, Handle: handle, Width: 200}}
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            for key in[]Key{Key.Escape, Key.Z, Key.Enter, Key.Delete} {
                let modifiers = key == Key.Z ? KeyModifiers.Primary : KeyModifiers.None
                PlatformInput.For(window).KeyPress(key, modifiers)
                PlatformInput.For(window).KeyRelease(key, modifiers)
            }
            Assert.Equal(4, bindings)
            PlatformInput.For(window).KeyPress(Key.Backspace, KeyModifiers.None)
            PlatformInput.For(window).KeyRelease(Key.Backspace, KeyModifiers.None)
            Assert.Equal(5, callbacks)
        } finally {
            window.Close()
        }
    }

    @Fact
    func SelectableTextClearsSelectionWhenFocusMoves() {
        let first = ElementHandle()
        let second = ElementHandle()
        let window = Window{
            Root: BuildCell(
                () -> Container{
                    Children: []Blob{
                        Text{Content: "first text", Selectable: true, Handle: first, Width: 200},
                        Text{Content: "second text", Selectable: true, Handle: second, Width: 200},
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(first.Focus())
            Assert.True(
                window.Input.SetSelection(
                    TextSelection{
                        Anchor: TextPosition(0, TextAffinity.Downstream),
                        Active: TextPosition(5, TextAffinity.Downstream)
                    }
                )
            )
            let node = first.AttachedNode() ?? throw InvalidOperationException("Text is not attached")
            let version = node.ScenePaintVersion
            Assert.True(second.Focus())
            Assert.Equal(0, node.Anchor)
            Assert.Equal(0, node.Caret)
            Assert.True(node.ScenePaintVersion > version)
        } finally {
            window.Close()
        }
    }

    @Fact
    func SelectableTextPreservesSelectionOnlyForAppendedContent() {
        let handle = ElementHandle()
        var content = "hello world"
        let cell = BuildCell(() -> Text{Content: content, Selectable: true, Handle: handle, Width: 200})
        let window = Window{Root: cell}
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            Assert.True(
                window.Input.SetSelection(
                    TextSelection{
                        Anchor: TextPosition(0, TextAffinity.Downstream),
                        Active: TextPosition(5, TextAffinity.Downstream)
                    }
                )
            )
            content += "!"
            cell.RequestRebuild()
            window.UpdateTree()
            Assert.Equal(5, window.Input.Selection?.Active.Offset)
            for replacement in[]string{"other text!", "other"} {
                content = replacement
                cell.RequestRebuild()
                window.UpdateTree()
                Assert.Equal(0, window.Input.Selection?.Anchor.Offset)
                Assert.Equal(0, window.Input.Selection?.Active.Offset)
                Assert.True(
                    window.Input.SetSelection(
                        TextSelection{
                            Anchor: TextPosition(0, TextAffinity.Downstream),
                            Active: TextPosition(3, TextAffinity.Downstream)
                        }
                    )
                )
            }
        } finally {
            window.Close()
        }
    }

    @Fact
    func VectorPathParseReportsOffendingPosition() {
        try {
            VectorPath.Parse("M 1e39 0 L 10 10 L 20 20 L 30 30", ElementRect{X: 0, Y: 0, Width: 100, Height: 100})
        } catch (error SvgParseException) {
            Assert.Contains("character position 6:", error.Message)
            return
        }
        Assert.Fail("Out-of-range coordinates must be rejected")
    }

    @Fact
    func PlayUsesDefaultSpecification() {
        let original = Motion.Default
        let pump = MotionPump()
        let cell = BuildCell(() -> Text{})
        cell.BindPump(pump)
        let animation = cell.CreateAnim(0.0)
        try {
            Motion.Default = Motion.Tween(TimeSpan.FromMilliseconds(1000.0))
            animation.Play(2.0, 10.0)
            Assert.Equal(2.0, animation.Value)
            Assert.Equal(10.0, animation.Target)
            pump.Sweep(0.5)
            Assert.Equal(6.0, animation.Value)
            animation.Play(4.0, 12.0)
            Assert.Equal(4.0, animation.Value)
            pump.Sweep(1.0)
            Assert.Equal(12.0, animation.Value)
            Assert.False(animation.IsRunning)
        } finally {
            cell.DisposeMounted()
            Motion.Default = original
        }
    }

    @Fact
    func SelectableTextUsesConfiguredSelectionColor() {
        let defaultText = Text{}
        Assert.Equal(TextEntry{}.SelectionColor, defaultText.SelectionColor)
        let handle = ElementHandle()
        var color = Color.Rgb(255, 0, 0)
        let cell = BuildCell(() -> Text{Content: "text", Selectable: true, SelectionColor: color, Handle: handle})
        let window = Window{Root: cell}
        try {
            window.UpdateTree()
            let node = handle.AttachedNode() ?? throw InvalidOperationException("Text is not attached")
            Assert.Equal(color, node.SelectionColor)
            let version = node.ScenePaintVersion
            color = Color.Rgb(0, 255, 0)
            cell.RequestRebuild()
            window.UpdateTree()
            Assert.Equal(color, node.SelectionColor)
            Assert.True(node.ScenePaintVersion > version)
        } finally {
            window.Close()
        }
    }

    @Fact
    func StrokeInitOptionsKeepDefaultsAndValidateMiterLimit() {
        let defaults = Stroke(Color.White, 2.0)
        Assert.Equal(StrokeCap.Butt, defaults.Cap)
        Assert.Equal(StrokeJoin.Miter, defaults.Join)
        Assert.Equal(4.0, defaults.MiterLimit)
        Assert.Null(defaults.Dashes)
        let stroke = Stroke(
            Color.White,
            2.0,
            StrokeCap.Round,
            StrokeJoin.Bevel,
            0.0,
            VectorEffect.None,
            []float64{2.0, 3.0},
            1.0
        )
        Assert.Equal(StrokeCap.Round, stroke.Cap)
        Assert.Equal(StrokeJoin.Bevel, stroke.Join)
        Assert.Equal(0.0, stroke.MiterLimit)
        Assert.Equal([]float64{2.0, 3.0}, stroke.Dashes)
        Assert.Equal(1.0, stroke.DashOffset)
        for limit in[]float64{-1.0, Double.NaN, Double.PositiveInfinity, Double.NegativeInfinity} {
            var rejected = false
            try {
                let invalid = Stroke(Color.White, 2.0, miterLimit: limit)
            } catch (_ ArgumentOutOfRangeException) {
                rejected = true
            }
            Assert.True(rejected)
        }
    }

    @Fact
    func ShaderValidatesDoubleLayoutDistancesBeforeNarrowing() {
        let program = ShaderProgram.LoadBuiltIn("filtered_backdrop")
        let effect = Shader(program){ .BackdropOutset: 1.25, .BackdropBlur: 2.25 }
        Assert.True(effect.SamplesBackdrop)
        Assert.Equal(1.25, effect.BackdropOutset)
        Assert.Equal(2.25, effect.BackdropBlur)
        effect.CopySnapshot(out var snapshot)
        Assert.Equal(6.75F, snapshot.BackdropOutset)
        Assert.Equal(2.25F, snapshot.BackdropBlur)
        Assert.True(effect.SetParameter(0, Color.Rgba(255, 128, 0, 128)))
        let c = effect.GetParameter(0)
        Assert.InRange(c.W, 0.50F, 0.51F)
        Assert.InRange(c.X, 0.50F, 0.51F)
        for distance in[]float64{-Double.Epsilon, Double.NaN, Double.PositiveInfinity, 256.0000001} {
            Assert.Throws[ArgumentOutOfRangeException](
                () -> {
                    Shader(program){ .BackdropOutset: distance }
                }
            )
        }
        for distance in[]float64{-Double.Epsilon, Double.NaN, Double.PositiveInfinity, 86.0} {
            Assert.Throws[ArgumentOutOfRangeException](
                () -> {
                    Shader(program){ .BackdropBlur: distance }
                }
            )
        }
        Assert.Throws[ArgumentException](
            () -> {
                effect.SamplesBackdrop = false
            }
        )
    }

    @Fact
    func CrossElementDragAndShiftClickSelectAcrossBlocksBulletsAndTables() {
        let heading = ElementHandle()
        let bullet1 = ElementHandle()
        let bullet2 = ElementHandle()
        let c00 = ElementHandle()
        let c01 = ElementHandle()
        let c10 = ElementHandle()
        let c11 = ElementHandle()
        let code = ElementHandle()
        let button = ElementHandle()
        using let host = TestClipboardHost{Text: ""}
        let window = Window{
            Size: LayoutSize(400, 360),
            Root: BuildCell(
                () -> Container{
                    Width: 400,
                    Height: 360,
                    OverflowY: Overflow.Scroll,
                    Gap: 6,
                    Children: []Blob{
                        Text{Content: "Heading text", Selectable: true, Handle: heading, Width: 360, FontSize: 16},
                        Row{
                            Gap: 6,
                            Children: []Blob{
                                Text{Content: "•", Width: 14, FontSize: 16},
                                Text{
                                    Content: "First bullet",
                                    Selectable: true,
                                    Handle: bullet1,
                                    Width: 340,
                                    FontSize: 16
                                },
                            }
                        },
                        Row{
                            Gap: 6,
                            Children: []Blob{
                                Text{Content: "•", Width: 14, FontSize: 16},
                                Text{
                                    Content: "Second bullet",
                                    Selectable: true,
                                    Handle: bullet2,
                                    Width: 340,
                                    FontSize: 16
                                },
                            }
                        },
                        Container{
                            Children: []Blob{
                                Row{
                                    Children: []Blob{
                                        Text{Content: "ColA", Selectable: true, Handle: c00, Width: 160, FontSize: 16},
                                        Text{Content: "ColB", Selectable: true, Handle: c01, Width: 160, FontSize: 16},
                                    }
                                },
                                Row{
                                    Children: []Blob{
                                        Text{Content: "Val1", Selectable: true, Handle: c10, Width: 160, FontSize: 16},
                                        Text{Content: "Val2", Selectable: true, Handle: c11, Width: 160, FontSize: 16},
                                    }
                                },
                            }
                        },
                        Row{
                            Gap: 6,
                            Children: []Blob{
                                Text{Content: "1", Width: 16, FontSize: 16},
                                Text{Content: "let x = 1", Selectable: true, Handle: code, Width: 340, FontSize: 16},
                            }
                        },
                        Button{Handle: button, Width: 80, Height: 24},
                    },
                }
            )
        }
        host.Resize(400, 360, 400, 360)
        window.Attach(host)
        try {
            window.UpdateTree()
            let hBox = heading.BorderBox
            let b1Box = bullet1.BorderBox
            let codeBox = code.BorderBox
            let c11Box = c11.BorderBox
            let input = PlatformInput.For(window)
            let none = KeyModifiers.None
            let shift = KeyModifiers.Shift

            // Forward drag from start of heading through bullets, 2x2 table, and end of code block.
            input.PointerMove(0, PointerDevice.Mouse, hBox.X + 1.0, hBox.Y + hBox.Height * 0.5, none, 0.0F)
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                hBox.X + 1.0,
                hBox.Y + hBox.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                codeBox.X + codeBox.Width - 1.0,
                codeBox.Y + codeBox.Height * 0.5,
                none,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                codeBox.X + codeBox.Width - 1.0,
                codeBox.Y + codeBox.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )

            let expectedAll = "Heading text\nFirst bullet\nSecond bullet\nColA\tColB\nVal1\tVal2\nlet x = 1"
            Assert.Equal(expectedAll, window.Input.SelectedText)
            Assert.Null(PlatformInput.For(window).Editor)
            Assert.NotNull(window.Input.Selection)
            input.KeyPress(Key.C, KeyModifiers.Primary)
            input.KeyRelease(Key.C, KeyModifiers.Primary)
            Assert.Equal(expectedAll, host.Text)

            // Backward drag from end of Val2 up to start of First bullet.
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                c11Box.X + c11Box.Width - 1.0,
                c11Box.Y + c11Box.Height * 0.5,
                none,
                0.0F
            )
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                c11Box.X + c11Box.Width - 1.0,
                c11Box.Y + c11Box.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerMove(0, PointerDevice.Mouse, b1Box.X + 1.0, b1Box.Y + b1Box.Height * 0.5, none, 1.0F)
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                b1Box.X + 1.0,
                b1Box.Y + b1Box.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )
            Assert.Equal("First bullet\nSecond bullet\nColA\tColB\nVal1\tVal2", window.Input.SelectedText)

            // Drag starting in the bullet marker column (left of First bullet) down to end of Second bullet.
            let b2Box = bullet2.BorderBox
            input.PointerMove(0, PointerDevice.Mouse, 2.0, b1Box.Y + b1Box.Height * 0.5, none, 0.0F)
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                2.0,
                b1Box.Y + b1Box.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                b2Box.X + b2Box.Width - 1.0,
                b2Box.Y + b2Box.Height * 0.5,
                none,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                b2Box.X + b2Box.Width - 1.0,
                b2Box.Y + b2Box.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )
            Assert.Equal("First bullet\nSecond bullet", window.Input.SelectedText)

            // Shift+Click from start of ColA to end of Val2 extends across the table.
            let c00Box = c00.BorderBox
            input.PointerMove(0, PointerDevice.Mouse, c00Box.X + 1.0, c00Box.Y + c00Box.Height * 0.5, none, 0.0F)
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                c00Box.X + 1.0,
                c00Box.Y + c00Box.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                c00Box.X + 1.0,
                c00Box.Y + c00Box.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                c11Box.X + c11Box.Width - 1.0,
                c11Box.Y + c11Box.Height * 0.5,
                shift,
                0.0F
            )
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                c11Box.X + c11Box.Width - 1.0,
                c11Box.Y + c11Box.Height * 0.5,
                PointerButton.Primary,
                shift,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                c11Box.X + c11Box.Width - 1.0,
                c11Box.Y + c11Box.Height * 0.5,
                PointerButton.Primary,
                shift,
                0.0F
            )
            Assert.Equal("ColA\tColB\nVal1\tVal2", window.Input.SelectedText)

            // Primary+A selects all selectable text in scope.
            input.KeyPress(Key.A, KeyModifiers.Primary)
            input.KeyRelease(Key.A, KeyModifiers.Primary)
            Assert.Equal(expectedAll, window.Input.SelectedText)

            // Focusing a non-selectable control clears every selected node.
            Assert.True(button.Focus())
            Assert.Equal("", window.Input.SelectedText)
            for h in[]ElementHandle{heading, bullet1, bullet2, c00, c01, c10, c11, code} {
                let n = h.AttachedNode() ?? throw InvalidOperationException("Text is not attached")
                Assert.Equal(0, n.Anchor)
                Assert.Equal(0, n.Caret)
            }
        } finally {
            window.Close()
        }
    }

    @Fact
    func SelectedTextReportsUnmaskedEntryEditorAndSelectableText() {
        let entry = ElementHandle()
        let password = ElementHandle()
        let editor = ElementHandle()
        let text = ElementHandle()
        using let controller = TextEditorController(TextDocument("editor line"))
        let window = Window{
            Root: BuildCell(
                () -> Container{
                    Children: []Blob{
                        TextEntry{Value: "hello entry", Handle: entry, Width: 200},
                        TextEntry{Value: "secret", Password: true, Handle: password, Width: 200},
                        TextEditor{Controller: controller, Handle: editor, Width: 200, Height: 60},
                        Text{Content: "plain selectable", Selectable: true, Handle: text, Width: 200},
                    },
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.Equal("", window.Input.SelectedText)

            Assert.True(entry.Focus())
            Assert.True(window.Input.SetSelection(0, 5))
            Assert.Equal("hello", window.Input.SelectedText)

            Assert.True(password.Focus())
            Assert.True(window.Input.SetSelection(0, 6))
            Assert.Equal("", window.Input.SelectedText)

            Assert.True(editor.Focus())
            Assert.True(window.Input.SetSelection(0, 6))
            Assert.Equal("editor", window.Input.SelectedText)

            Assert.True(text.Focus())
            Assert.True(window.Input.SetSelection(6, 16))
            Assert.Equal("selectable", window.Input.SelectedText)
            Assert.Null(PlatformInput.For(window).Editor)

            window.Input.ClearFocus()
            Assert.Equal("", window.Input.SelectedText)
        } finally {
            window.Close()
        }
    }

    @Fact
    func CrossElementSelectionClipsScrollableAncestorsAndSuppressesClickAfterDrag() {
        let code = ElementHandle()
        let below = ElementHandle()
        let reasonText = ElementHandle()
        var reasonClicks = 0
        let longCode = "line01\nline02\nline03\nline04\nline05\nline06\nline07\nline08\nline09\nline10"
        let window = Window{
            Root: BuildCell(
                () -> Container{
                    Width: 360,
                    Height: 360,
                    OverflowY: Overflow.Scroll,
                    FlexDirection: FlexDirection.Column,
                    Gap: 8,
                    Children: []Blob{
                        Container{
                            Width: 320,
                            Height: 40,
                            OverflowY: Overflow.Scroll,
                            Children: []Blob{Text{Content: longCode, Selectable: true, Handle: code, Width: 300},},
                        },
                        Text{Content: "Paragraph below code", Selectable: true, Handle: below, Width: 320},
                        Container{
                            Width: 320,
                            Padding: Edges(4),
                            OnClick: () -> {
                                reasonClicks++
                            },
                            Children: []Blob{
                                Text{Content: "Reasoning body text", Selectable: true, Handle: reasonText, Width: 300},
                            },
                        },
                    },
                }
            )
        }
        try {
            window.UpdateTree()
            let input = PlatformInput.For(window)
            let none = KeyModifiers.None

            // Dragging inside the paragraph directly below the clipped scrollable code block
            // must select only the paragraph, not the unclipped tail of longCode.
            let belowBox = below.BorderBox
            input.PointerMove(0, PointerDevice.Mouse, belowBox.X + 1.0, belowBox.Y + belowBox.Height * 0.5, none, 0.0F)
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                belowBox.X + 1.0,
                belowBox.Y + belowBox.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                belowBox.X + belowBox.Width - 1.0,
                belowBox.Y + belowBox.Height * 0.5,
                none,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                belowBox.X + belowBox.Width - 1.0,
                belowBox.Y + belowBox.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )
            Assert.Equal("Paragraph below code", window.Input.SelectedText)

            // Drag-selecting text inside a clickable container suppresses OnClick on release.
            let reasonBox = reasonText.BorderBox
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                reasonBox.X + 1.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                none,
                0.0F
            )
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                reasonBox.X + 1.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                reasonBox.X + reasonBox.Width - 1.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                none,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                reasonBox.X + reasonBox.Width - 1.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )
            Assert.Equal("Reasoning body text", window.Input.SelectedText)
            Assert.Equal(0, reasonClicks)

            // A plain click without dragging still fires OnClick.
            input.PointerMove(
                0,
                PointerDevice.Mouse,
                reasonBox.X + 4.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                none,
                0.0F
            )
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                reasonBox.X + 4.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                PointerButton.Primary,
                none,
                1.0F
            )
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                reasonBox.X + 4.0,
                reasonBox.Y + reasonBox.Height * 0.5,
                PointerButton.Primary,
                none,
                0.0F
            )
            Assert.Equal(1, reasonClicks)
        } finally {
            window.Close()
        }
    }

    @Fact
    func DeclarationAndVirtualGuardsRejectInvalidValues() {
        Assert.Throws[ArgumentOutOfRangeException](
            () -> {
                let _ = VirtualItem{Index: -1}
            }
        )
        Assert.Throws[ArgumentOutOfRangeException](
            () -> {
                let img = Image()
                img.Fit = ContentFit(99)
            }
        )
        Assert.Throws[ArgumentOutOfRangeException](
            () -> {
                let surface = GpuSurface()
                surface.PixelsPerUnit = 0.0
            }
        )
        Assert.Throws[ArgumentOutOfRangeException](
            () -> {
                let surface = GpuSurface()
                surface.Sampling = GpuSurfaceSampling(99)
            }
        )
        Assert.Throws[ArgumentNullException](
            () -> {
                let _ = Color.Parse(NullValue[string]{}.Value)
            }
        )
        let badVirtual = Window{Root: NegativeCountVirtualCell(), Size: LayoutSize(100, 100),}
        try {
            Assert.Throws[ArgumentOutOfRangeException](() -> badVirtual.UpdateTree())
        } finally {
            badVirtual.Close()
        }
    }
}

private class NegativeCountVirtualCell : Cell {
    protected override func Build() Blob -> Virtual{Source: NegativeCountVirtualSource(), Width: 100, Height: 100,}
}

private class NegativeCountVirtualSource : VirtualState, VirtualSource {
    public func State(current VirtualState?) VirtualState -> this

    public override func NeedsRealize(viewport VirtualViewport) bool -> false

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        output.ItemCount = -1
    }
}

internal class BuildCell(build() -> Blob) : Cell {
    internal func CreateAnim[T](initial T) Anim[T] -> Animate(initial)

    protected override func Build() Blob -> build()
}
