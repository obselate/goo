package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Text
import System.Threading.Tasks

// What events, models and options carry, and calls that no other file makes.
shared class Details {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)
    private let Assets string = "../../../Goo.Tests/Assets"

    private func At(point Point) string -> "${N(point.X)},${N(point.Y)}"

    // The properties that a change of all properties at once moves when only one is named.
    private func Only(name TransitionProperty) string {
        let box = ElementHandle{}
        var big = false
        let page = Page(() -> Container{ Width: 400, Height: 300, Container{
            Handle: box, Position: PositionType.Absolute, Width: big ? 200 : 100, Height: big ? 200 : 100, Left: big ? 100 : 0, Top: big ? 100 : 0, Padding: big ? 40 : 0,
            TransitionDuration: TimeSpan.FromSeconds(1), TransitionProperties: []TransitionProperty{ name }
        } })
        let host = Show(page)
        big = true
        page.Redraw()
        Frames(host, 30)
        let part = (value float64, from float64, to float64) -> value == to ? "" : value == from ? "?" : "~"
        return "$name:${part(box.BorderBox.X, 0, 100)}x${part(box.BorderBox.Y, 0, 100)}y${part(box.BorderBox.Width, 100, 200)}w${part(box.BorderBox.Height, 100, 200)}h${part(box.ContentBox.X - box.BorderBox.X, 0, 40)}p"
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("each-cursor-reaches-the-window", () -> {
            let seen = List[Cursor]{}
            for cursor in Enum.GetValues[Cursor]() {
                using let host = Windows.Open(() -> Container{ Width: 50, Height: 50, Cursor: cursor })
                host.Input.PointerMove(1, PointerDevice.Mouse, 10, 10, KeyModifiers.None, 0)
                host.Pump()
                if host.Shown == cursor { seen.Add(cursor) }
            }
            return string.Join(" ", seen)
        }),
        ("only-the-named-property-changes-over-time", () -> string.Join(" ", []TransitionProperty{ TransitionProperty.All, TransitionProperty.Left, TransitionProperty.Top, TransitionProperty.Width, TransitionProperty.Height, TransitionProperty.Padding, TransitionProperty.PaddingLeft, TransitionProperty.Opacity }.Select(Only))),
        ("each-action-reaches-the-page", () -> {
            let seen = List[AccessibilityAction]{}
            let all = Enum.GetValues[AccessibilityAction]()
            let host = Show(() -> Container{ AccessibilityRole: AccessibilityRole.Slider, Accessibility: Accessibility{ Actions: all, OnAction: request -> {
                seen.Add(request.Action)
                return true
            } } })
            let node = host.Find(AccessibilityRole.Slider)!!
            for action in all { host.PerformAccessibilityAction(node.Id, switch action {
                case AccessibilityAction.SetValue: AccessibilityActionRequest.SetValue("a")
                case AccessibilityAction.SetSelection: AccessibilityActionRequest.SetSelection(0, 1)
                case AccessibilityAction.Scroll: AccessibilityActionRequest.Scroll(1, 2)
                default: AccessibilityActionRequest(action)
            }) }
            return Join(node.Actions.Count, string.Join(" ", seen))
        }),
        ("reader-links", () -> {
            let handle = ElementHandle{}
            let one = []ElementHandle{ handle }
            let host = Show(() -> Column(Text("a"){ Handle = handle }, Container{ AccessibilityRole: AccessibilityRole.Dialog, Accessibility: Accessibility{ Modal: false, MultiSelectable: true, Relationships: AccessibilityRelationships{ Controls: one, Owns: one, FlowTo: one, ErrorMessage: one, ActiveDescendant: handle } } }))
            let id = host.Find(AccessibilityRole.Text)!!.Id
            let node = host.Find(AccessibilityRole.Dialog)!!
            let links = node.Relationships
            return Join(links.Controls.Single() == id, links.Owns.Single() == id, links.FlowTo.Single() == id, links.ErrorMessage.Single() == id, links.ActiveDescendant == id, node.Modal, node.MultiSelectable)
        }),
        ("accessibility-defaults", () -> {
            let a = Accessibility{}
            return Join(a.Role, a.Checked == nil, a.Selected == nil, a.Expanded == nil, a.Required == nil, a.Invalid == nil, a.Busy == nil, a.Level == nil, a.PositionInSet == nil, a.SizeOfSet == nil, a.RowIndex == nil, a.ColumnIndex == nil, a.RowCount == nil, a.ColumnCount == nil, a.Orientation == nil, a.HasPopup == nil, a.Live, a.Atomic == nil, a.Hidden, a.Actions.Count, a.OnAction == nil)
        }),
        ("drag-carries", () -> {
            let log = List[string]{}
            let host = Show(() -> Row(
                Container{ Width: 100, Height: 100, DragSource: DragSource(e -> {
                    log.Add("start:${At(e.Position)}:${At(e.WindowPosition)}:${e.Device}:${e.IsPointer}")
                    return DragData("item", DragEffect.Move)
                }, e -> log.Add("end:${e.Kind}:${e.Effect}:${e.SourceRemovalRequired}")) },
                Container{ Width: 100, Height: 100, DropTarget: DropTarget(e -> e.AllowedEffects, e -> {
                    if e.Kind is DragEventKind.Enter or DragEventKind.Drop { log.Add("${e.Kind}:${At(e.Position)}:${At(e.WindowPosition)}:${e.AllowedEffects}:${e.Effect}:${e.IsPointer}:${e.Device}:${e.IsPreview}:${e.Data.AllowedEffects}") }
                }, true){ Formats = []string{ "text/custom" } } }))
            Down(host, 10, 10)
            Move(host, 50, 10)
            Move(host, 150, 20)
            Move(host, 160, 20)
            Up(host, 160, 20)
            return string.Join(" ", log)
        }),
        ("pointer-drag-carries", () -> {
            let log = List[string]{}
            let host = Show(() -> Container{ OnPointerDrag: _ -> log.Add("parent"), Container{ MarginStart: 100, Width: 100, Height: 100, OnPointerDrag: e -> {
                log.Add("${e.Phase}:${At(e.Position)}:${At(e.WindowPosition)}:${e.Device}:${e.PointerId}:${e.IsOverTarget}")
                e.PreventDefault()
                e.StopPropagation()
            } } })
            Down(host, 110, 10)
            Move(host, 150, 10)
            Move(host, 350, 10)
            Up(host, 350, 10)
            return string.Join(" ", log)
        }),
        ("pointer-carries", () -> {
            let log = List[string]{}
            let host = Show(() -> Container{ Width: 100, Height: 100, OnPointerMove: e -> log.Add("${At(e.Delta)}:${e.Buttons}:${e.IsPrimary}:${e.Pressure}:${e.Modifiers == KeyModifiers.Shift}"), OnPointerDown: e -> {
                e.Capture()
                e.ReleaseCapture()
            } })
            host.Input.PointerMove(1, PointerDevice.Pen, 10, 10, KeyModifiers.Shift, 0.5F)
            host.Input.PointerMove(1, PointerDevice.Pen, 15, 12, KeyModifiers.Shift, 0.5F)
            host.RenderFrame()
            Down(host, 15, 12)
            Move(host, 300, 12)
            return string.Join(" ", log)
        }),
        ("wheel-carries", () -> {
            var log = ""
            let host = Show(() -> Container{ OnWheel: _ -> log += "parent", Container{ MarginStart: 50, Width: 100, Height: 100, OnWheel: e -> {
                log += "${At(e.Position)} ${At(e.WindowPosition)} ${At(e.Delta)} ${e.Modifiers == KeyModifiers.Ctrl} "
                e.StopPropagation()
            } } })
            host.Input.PointerWheel(60, 10, 0, -2, KeyModifiers.Ctrl)
            host.RenderFrame()
            return log.TrimEnd()
        }),
        ("key-stops-before-the-parent", () -> {
            var log = ""
            let host = Show(() -> Container{ OnKeyDown: _ -> {
                log += "parent "
                return false
            }, Container{ Focusable: true, AutoFocus: true, OnKeyDown: e -> {
                log += "child "
                if e.Key == Key.A { e.StopPropagation() }
                if e.Key == Key.B { e.PreventDefault() }
                return false
            } } })
            host.RenderFrame()
            Press(host, Key.A)
            Press(host, Key.B)
            Press(host, Key.C)
            return log.TrimEnd()
        }),
        ("gestures-carry", () -> {
            let last = (gesture Func[List[string], GestureRecognizer], moves ...(int64, float64)) -> {
                let log = List[string]{}
                let one = gesture(log)
                let host = Show(() -> Container(Container{ MarginStart: 50, Width: 200, Height: 200, Gestures: []GestureRecognizer{ one } }))
                for finger in moves.Select(m -> m.Item1).Distinct() {
                    host.Input.PointerPress(finger, PointerDevice.Touch, 100 * finger, 100, PointerButton.Primary, KeyModifiers.None, 1)
                    host.RenderFrame()
                }
                for (finger, x) in moves {
                    host.Input.PointerMove(finger, PointerDevice.Touch, x, 100, KeyModifiers.None, 1)
                    host.RenderFrame()
                }
                return log[^1]
            }
            return Join(last(log -> PanGesture(e -> log.Add("${e.Phase}:${At(e.Position)}:${At(e.WindowPosition)}:${At(e.Delta)}")), (1, 150), (1, 160)),
                last(log -> TransformGesture(e -> log.Add("${e.Phase}:${At(e.Center)}:${At(e.WindowCenter)}:${At(e.Translation)}")), (1, 60), (2, 240)))
        }),
        ("gesture-made-in-build", () -> {
            let log = List[string]{}
            let host = Show(() -> Container{ Width: 200, Height: 200, Gestures: []GestureRecognizer{ PanGesture(e -> log.Add("${e.Phase}:${e.Reason}")) } })
            host.Input.PointerPress(1, PointerDevice.Touch, 10, 10, PointerButton.Primary, KeyModifiers.None, 1)
            for x in []int32{ 60, 100, 140 } {
                host.Input.PointerMove(1, PointerDevice.Touch, x, 10, KeyModifiers.None, 1)
                host.RenderFrame()
            }
            host.Input.PointerRelease(1, PointerDevice.Touch, 140, 10, PointerButton.Primary, KeyModifiers.None, 0)
            return string.Join(" ", log)
        }),
        ("event-models", () -> {
            let back = BackGestureProgress(0.5, BackSwipeEdge.Left, 1, 2)
            let pan = PanGestureEvent(GesturePhase.Changed, Point(1, 2), Point(3, 4), Point(5, 6), Point(7, 8), GestureCancelReason.None)
            let press = PressGestureEvent(GesturePhase.Started, Point(1, 2), Point(3, 4), GestureCancelReason.FocusLost)
            let tap = TapGestureEvent(Point(1, 2), Point(3, 4))
            let candidates = TextCandidateEvent([]string{ "a", "b" }, 1, true)
            let composition = TextCompositionEvent("abc", 1, 2)
            return Join(back.Progress, back.Edge, back.TouchX, back.TouchY, At(pan.Delta), At(pan.Translation), pan.Reason, press.Reason, At(press.WindowPosition), At(tap.Position), At(tap.WindowPosition), candidates.Candidates.Count, candidates.SelectedCandidate, candidates.Horizontal, composition.Text, composition.SelectionStart, composition.SelectionLength)
        }),
        ("focus-order-by-hand", () -> {
            let one = ElementHandle{}
            let two = ElementHandle{}
            let three = ElementHandle{}
            let host = Show(() -> Column(Button{ Handle: one, Height: 20, FocusNavigation: FocusNavigation(true, down: three) }, Button{ Handle: two, Height: 20 }, Button{ Handle: three, Height: 20, FocusNavigation: FocusNavigation(true, up: one, left: two, right: two) }))
            one.Focus()
            host.RenderFrame()
            let after = (key Key) -> {
                Press(host, key)
                return one.IsFocused ? "one" : two.IsFocused ? "two" : three.IsFocused ? "three" : "none"
            }
            return Join(after(Key.Down), after(Key.Left), after(Key.Down), after(Key.Up))
        }),
        ("focus-scope-by-code", () -> {
            let outside = ElementHandle{}
            let box = ElementHandle{}
            let inside = ElementHandle{}
            let host = Show(() -> Column(Button{ Handle: outside, Height: 20 }, Container{ Handle: box, Focusable: true, Button{ Height: 20 }, Button{ Handle: inside, Height: 20 } }))
            outside.Focus()
            host.RenderFrame()
            let area = box.FocusScope(FocusScopeOptions(true, true, inside))
            Frames(host, 2)
            let log = Join(area.IsActive, area.Order > 0, inside.IsFocused)
            area.Close()
            Frames(host, 2)
            return Join(log, area.IsActive, outside.IsFocused)
        }),
        ("list-source-sees-the-list", () -> {
            let log = List[string]{}
            let list = ElementHandle{}
            let host = Show(() -> Virtual(Watcher(log)){ Handle = list, Width = 100, Height = 100, RowGap = 3, ColumnGap = 4, FlexDirection = FlexDirection.Column, FlexWrap = FlexWrap.NoWrap })
            Frames(host, 2)
            return log[^1]
        }),
        ("alignment-in-each-box", () -> string.Join(" ", []Func[ElementHandle, Element]{
            h -> Row{ Width: 100, Height: 50, JustifyContent: JustifyContent.End, AlignItems: AlignItems.Center, Container{ Handle: h, Width: 10, Height: 10 } },
            h -> Column{ Width: 100, Height: 50, JustifyContent: JustifyContent.End, AlignItems: AlignItems.Center, Container{ Handle: h, Width: 10, Height: 10 } },
            h -> Button(Container{ Handle: h, Width: 10, Height: 10 }){ Width = 100, Height = 50, JustifyContent = JustifyContent.End, AlignItems = AlignItems.Center, FlexDirection = FlexDirection.Row },
            h -> Portal{ Position: PositionType.Absolute, Left: 0, Top: 0, Width: 100, Height: 50, JustifyContent: JustifyContent.End, AlignItems: AlignItems.Center, FlexDirection: FlexDirection.Row, Container{ Handle: h, Width: 10, Height: 10 } }
        }.Select(build -> {
            let handle = ElementHandle{}
            return Boxes(() -> Container{ AlignItems: AlignItems.Start, build(handle) }, handle)
        }))),
        ("layout-and-wrap-in-each-box", () -> string.Join(" ", []Func[[]Blob, Element]{
            c -> Row{ Width: 20, FlexWrap: FlexWrap.Wrap, RowGap: 5, ColumnGap: 1, ...c }, c -> Button(c){ Width = 20, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 1 }, c -> Portal{ Width: 20, Position: PositionType.Absolute, FlexDirection: FlexDirection.Row, FlexWrap: FlexWrap.Wrap, RowGap: 5, ColumnGap: 1, ...c },
            c -> Row{ Width: 20, Layout: Overlay(LayoutAlign.End), ...c }, c -> Column{ Width: 20, Layout: Overlay(LayoutAlign.End), ...c }, c -> Button(c){ Width = 20, Layout = Overlay(LayoutAlign.End) }, c -> Portal{ Width: 20, Position: PositionType.Absolute, Layout: Overlay(LayoutAlign.End), ...c }
        }.Select(build -> {
            let handle = ElementHandle{}
            return Boxes(() -> Container{ AlignItems: AlignItems.Start, build([]Blob{ Container{ Width: 15, Height: 10 }, Container{ Handle: handle, Width: 15, Height: 10 } }) }, handle)
        }))),
        ("scrollbar-values", () -> {
            let bar = Scrollbar{ Visibility: ScrollbarVisibility.Always, Thickness: 1, ThumbThickness: 2, Radius: 3, Inset: 4, HitThickness: 5, MinThumbLength: 6, ThumbColor: Red, ThumbHoverColor: Blue, ThumbActiveColor: Blue, TrackColor: Red, TrackHoverColor: Blue, HideDelay: TimeSpan.FromSeconds(7), FadeDuration: TimeSpan.FromSeconds(8), ReserveSpace: true }
            let next = Scrollbar(bar){ Thickness = 9 }
            return Join(next.Visibility, next.Thickness, next.ThumbThickness, next.Radius, next.Inset, next.HitThickness, next.MinThumbLength, next.ThumbColor == Red, next.ThumbHoverColor == Blue, next.ThumbActiveColor == Blue, next.TrackColor == Red, next.TrackHoverColor == Blue, next.HideDelay, next.FadeDuration, next.ReserveSpace)
        }),
        ("theme-values", () -> {
            let a = Style{}
            let b = Style{}
            let dark = Theme{}
            let font = FontSource.FromPath("Test", "$Assets/VendSans-VariableFont_wght.ttf")
            let theme = Theme{ Container: a, Button: b, Text: a, TextEntry: b, TextEditor: a, Shape: b, Svg: a, Image: b, Virtual: a, Portal: b, GpuSurface: a, Dark: dark, HighContrast: dark, Fonts: []FontSource{ font }, Backdrop: WindowBackdrop.Mica, BackdropFallbackColor: Red, ContentUnderTitlebar: true }
            theme.SetClass("x", a)
            return Join(theme.Container == a, theme.Button == b, theme.Text == a, theme.TextEntry == b, theme.TextEditor == a, theme.Shape == b, theme.Svg == a, theme.Image == b, theme.Virtual == a, theme.Portal == b, theme.GpuSurface == a, theme.Dark == dark, theme.HighContrast == dark, theme.Fonts!!.Single().Family, theme.Backdrop, theme.BackdropFallbackColor == Red, theme.ContentUnderTitlebar, theme.Classes["x"] == a, Theme{ BasedOn: theme }.BasedOn == theme)
        }),
        ("theme-change-with-an-overlay", () -> {
            let log = List[string]{}
            let host = Show(() -> Container{ Flex: 1 })
            let window = host.Window!!
            window.Theme = Theme{ Container: Style{ BackgroundColor: Color.Black } }
            host.RenderFrame()
            window.SetTheme(Theme{ Container: Style{ BackgroundColor: Color.White } }, Motion.Tween(TimeSpan.FromSeconds(1)), frame -> {
                log.Add("${frame.Progress < 1}:${N(frame.Size.Width)}:${frame.Outgoing.Width}")
                return Image(frame.Outgoing){ Width = 200, Height = 300 }
            })
            Frames(host, 90)
            return Join(log.Count > 0, log.FirstOrDefault(), Pixel(host.Capture(), 5, 5))
        }),
        ("picture-files", () -> {
            let size = (source ImageSource) -> "${source.Width}x${source.Height}"
            using let stream = File.OpenRead("$Assets/local-rgba.png")
            let saved = MemoryStream{}
            Fill(Red, 3, 2).SavePng(saved)
            saved.Position = 0
            let pixels = [4]uint8
            ImageSource(1, 1, []uint8{ 128, 0, 0, 128 }).CopyStraightPixels(pixels)
            return Join(string.Join(" ", []string{ "local-rgba.png", "local-rgb.jpg", "local-cmyk.jpg", "local-lossy.webp", "local-lossless-alpha.webp", "local-transparent.gif", "local-animated.gif", "local-animated.webp" }.Select(name -> size(ImageSource.FromFile("$Assets/$name")))), size(ImageSource.FromStream(stream)), size(ImageSource.TryDecode(saved)!!), string.Join(",", pixels), ImageSource.None.Width)
        }),
        ("picture-options", () -> {
            let options = ImageDecodeOptions(1, 2, 3, false, true)
            let small = ImageDecodeOptions.Thumbnail(4, 5)
            let full = ImageDecodeOptions.Default
            var error = ""
            try {
                ImageSource.FromBytes(Fill(Red, 20, 10).EncodePng(), ImageDecodeOptions{ MaxPixelsPerSide: 5 })
            } catch (limit ImageLimitException) {
                error = "${limit.Width}x${limit.Height}"
            }
            return Join(options.MaxEncodedBytes, options.MaxPixelsPerSide, options.MaxDecodedBytes, options.ColorManaged, options.StrictColorProfile, small.TargetWidth, small.TargetHeight, full.MaxPixelsPerSide, full.MaxDecodedBytes, full.ColorManaged, error)
        }),
        ("picture-element-values", () -> {
            let a Blob = Container{}
            let b Blob = Container{}
            let failed Action[Exception] = _ -> { }
            let source = Fill(Red)
            let e = Image(source, ContentFit.Cover){ Placeholder = a, Fallback = b, OnLoadFailed = failed, KeepPreviousWhilePending = true, PixelsPerUnit = 2 }
            let svg = Svg(SvgSource.Parse("<svg viewBox=\"1 2 3 4\"/>"), ContentFit.Fill){ Playing = false }
            return Join(e.Source == source, e.Fit, e.Placeholder == a, e.Fallback == b, e.OnLoadFailed == failed, e.KeepPreviousWhilePending, e.PixelsPerUnit, svg.Fit, svg.Playing, svg.Source!!.ViewBoxX, svg.Source!!.ViewBoxY, svg.Source!!.ViewBoxWidth, svg.Source!!.ViewBoxHeight)
        }),
        ("svg-from-a-stream", () -> Join(SvgSource.Load(MemoryStream(Encoding.UTF8.GetBytes("<svg viewBox=\"0 0 7 8\"/>"))).ViewBoxHeight, Error(() -> SvgSource.Load("missing.svg")))),
        ("field-values", () -> {
            let change Action[string] = _ -> { }
            let submit Action[string] = _ -> { }
            let options = TextInputOptions(InputPurpose.Email, EnterAction.Send)
            let e = TextEntry("v", change){ DefaultValue = nil, Placeholder = "p", ReadOnly = true, Password = true, InputOptions = options, OnSubmit = submit, SelectionColor = Red, CaretColor = Red, PlaceholderColor = Red }
            let next = TextEntry{ DefaultValue: "d" }
            return Join(e.Value, e.OnChange == change, e.Placeholder, e.ReadOnly, e.Password, e.InputOptions!!.Purpose, e.InputOptions!!.EnterAction, e.OnSubmit == submit, e.SelectionColor == Red, e.CaretColor == Red, e.PlaceholderColor == Red, next.DefaultValue, next.Value == nil)
        }),
        ("text-models", () -> {
            let click Action = () -> { }
            let style = Style{}
            let span = TextSpan("a", style, click)
            let styled = TextStyleRange("k", 1, 2, style)
            let command = TextCommand(TextCommandKind.MoveLeft, "t", true, TextPosition(3, TextAffinity.Upstream))
            let composition = TextComposition(TextRange(1, 2), "ab", 1, 0)
            let ime = TextIme(_ -> { }, _ -> { }, () -> { }, _ -> { })
            let plain TextSpan = "b"
            return Join(span.Text, span.Style == style, span.OnClick == click, span.OnClickAsync == nil, plain.Text, styled.Key, styled.Range.Start, styled.Range.Length, styled.Style == style, command.Kind, command.Text, command.ExtendSelection, command.Position!!.Offset, command.Position!!.Affinity, composition.Range.Length, composition.Text, composition.SelectionStart, composition.SelectionLength, []object?{ ime.OnInput, ime.OnComposition, ime.OnCompositionCancel, ime.OnCandidates }.All(o -> o != nil))
        }),
        ("snapshot-lines", () -> {
            let text = TextDocument("one\ntwo\r\nthree").Snapshot()
            return Join(text.LineCount, text.GetLineText(2), text.GetLineRange(1).Start, text.GetLineIndex(5), text.GetText(TextRange(4, 3)), text.Length)
        }),
        ("editor-command-from-the-system", () -> {
            var log = ""
            EmbeddedInput(out var host, out var editor, value -> log += value)
            let input = host.Input
            input.SetComposition("xy", 1, 0)
            host.RenderFrame()
            log += "${editor.Composition?.Text} "
            input.FinishComposition()
            host.RenderFrame()
            log += "${editor.Document.GetText()} "
            input.DeleteSurroundingText(1, 1)
            host.RenderFrame()
            log += "${editor.Document.GetText()} "
            input.SetCompositionRange(0, 1)
            host.RenderFrame()
            log += "${editor.Composition?.Range.Length} "
            input.CancelComposition()
            host.RenderFrame()
            let now = input.Editor!!
            return Join(log + now.Text, now.IsMultiline, now.IsReadOnly, now.IsPassword, now.CaretArea.Height > 0, PlatformInput.For(host.Window!!) == input)
        }),
        ("layer-changes-text-and-styles", () -> {
            let document = TextDocument("one two")
            let layer = TextPresentationLayer(document)
            let change = layer.ApplyTransaction([]TextChange{ TextChange(TextRange(0, 3), "three") }, []TextStyleRange{ TextStyleRange(TextRange(0, 5), Style{ Color: Red }, "a") })
            return Join(document.GetText(), change.Changes.Count, change.AfterVersion > change.BeforeVersion, layer.GetStyles().Single().Range.Length)
        }),
        ("own-value-to-animate", () -> {
            let both = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
            let converter = MotionConverter[Point](2, (point, to) -> {
                to[0] = point.X
                to[1] = point.Y
            }, from -> Point(from[0], from[1]))
            let numbers = [2]float64
            converter.Read(Point(5, 6), numbers)
            return Join(both.Count, both[0], both[1], MotionVelocity.Uniform(7).Value, converter.Dimensions, numbers[1], At(converter.Write([]float64{ 8, 9 })))
        }),
        ("motion-defaults", () -> {
            let page = Page{}
            let host = Show(page)
            let old = Motion.Default
            var log = ""
            try {
                Motion.Default = Motion.Tween(TimeSpan.FromSeconds(1))
                let anim = page.Move(0.0)
                anim.To(100)
                Frames(host, 31)
                log = Join(Motion.TimeScale, anim.Value is > 40 and < 60)
                anim.To(0, MotionVelocity.Uniform(0))
                anim.Play(10, 20)
                Frames(host, 90)
                log = Join(log, anim.Value)
            } finally {
                Motion.Default = old
            }
            return log
        }),
        ("layout-change-values", () -> {
            let spring = Motion.Tween(TimeSpan.FromSeconds(2))
            let one = LayoutTransition(TimeSpan.FromSeconds(1), Easing.EaseIn)
            return Join(one.Duration, one.Easing, one.SimulationFactory == nil, LayoutTransition(spring).SimulationFactory == spring)
        }),
        ("message-box-and-notification-models", () -> {
            let button = MessageBoxButton(3, "Save", true, false)
            let box = MessageBoxOptions{ Title: "t", Message: "m", Icon: MessageBoxIcon.Warning, Buttons: []MessageBoxButton{ button } }
            let note = Notification("id", "title", "body", "data", true)
            let options = NotificationOptions("scheme", "channel", "name", "icon")
            let tray = TrayOptions(Fill(Red), "tip", []MenuItem{ MenuItem("a", "A") })
            let file = FileDialogOptions("title", "/tmp", true, []FileDialogFilter{ FileDialogFilter("Text", "txt") }, "name")
            return Join(box.Title, box.Message, box.Icon, box.Buttons[0].Id, box.Buttons[0].Text, box.Buttons[0].Default, box.Buttons[0].Cancel, note.Id, note.Title, note.Body, note.Payload, note.Silent, options.ActivationScheme, options.ChannelId, options.ChannelName, options.SmallIconResource, tray.Icons.Count, tray.Tooltip, tray.Menu.Count, file.Title, file.InitialPath, file.Multiple, file.Filters[0].Name, file.SuggestedName)
        }),
        ("activation-model", () -> {
            let a = ApplicationActivation{ Kind: ApplicationActivationKind.OpenUri, IsInitial: true, Target: Uri("app:page"), Arguments: []string{ "a" }, Documents: []Uri{ Uri("file:///a") }, WorkingDirectory: "/", NotificationId: "n", ActionId: "x", Payload: "p" }
            return Join(a.Kind, a.IsInitial, a.Target, a.Arguments.Count, a.Documents.Count, a.WorkingDirectory, a.NotificationId, a.ActionId, a.Payload)
        }),
        ("window-numbers", () -> {
            let m = Show(Page{}, 200, 100, 2).Window!!.Metrics
            return Join(m.NativeWidth, m.NativeHeight, m.FramebufferWidth, m.FramebufferHeight, m.DisplayScaleX, m.DisplayScaleY, m.UiScale)
        }),
        ("window-place-model", () -> {
            let p = WindowPlacement{ Fields: WindowPlacementFields.Position | WindowPlacementFields.NormalSize, NormalBounds: ElementRect(1, 2, 3, 4), State: WindowState.Maximized, DisplayName: "d", DisplayBounds: ElementRect(0, 0, 5, 6), DisplayScale: 2 }
            return Join(p.Fields, p.NormalBounds.Width, p.State, p.DisplayName, p.DisplayBounds.Height, p.DisplayScale)
        }),
        ("window-picture", () -> {
            let host = Show(() -> Container{ Flex: 1, BackgroundColor: Red }, 20, 10)
            let task = host.Window!!.CaptureAsync()
            Wait(host, () -> task.IsCompleted)
            let saved = MemoryStream{}
            task.Result!!.SavePng(saved)
            return Join(task.Result!!.Width, task.Result!!.Height, Pixel(task.Result!!, 5, 5), saved.Length > 50)
        }),
        ("offscreen-options", () -> {
            let o = OffscreenRenderOptions(LayoutSize(20, 10), 2){ Background = Red, MaxBytes = 5000, Settle = true }
            let p = OffscreenRenderOptions.FromPixels(30, 40)
            return Join(N(o.Size.Width), o.PixelWidth, o.PixelHeight, o.Background == Red, o.MaxBytes, o.Settle, p.PixelWidth, p.PixelHeight)
        }),
        ("input-options-of-the-window", () -> {
            let host = Show(() -> TextEntry{ AutoFocus: true, DefaultValue: "one two" })
            host.RenderFrame()
            let input = host.Window!!.Input
            input.SmoothScrolling = false
            input.WheelScrollScale = 2
            input.DragStartDistance = 9
            input.SetSelection(4, 7)
            let text = input.SelectedText
            input.SetSelection(TextSelection(TextPosition(0), TextPosition(3)))
            return Join(input.SmoothScrolling, input.WheelScrollScale, input.DragStartDistance, input.DirectionalFocus, text, input.SelectedText)
        }),
        ("back-with-progress", () -> {
            let host = Show(Page{})
            var log = ""
            let handler = NavigationHandler{ CanGoBack: () -> true, OnBack: () -> log += "back ", CanGoForward: () -> false, OnForward: () -> log += "forward ", OnBackProgress: _ -> { }, OnBackCancelled: () -> { } }
            let window = host.Window!!
            var went = ""
            {
                using let _ = window.RegisterNavigation(handler)
                went = Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward())
            }
            return Join(log + went, window.CanNavigateBack)
        }),
        ("callbacks-with-values", () -> {
            var log = ""
            let page = Caller{}
            Show(page)
            page.One(value -> log += value, "a")
            page.Two((x, y) -> log += "$x$y", "b", 1)
            page.Later(() -> {
                log += "c"
                return Task.CompletedTask
            })
            page.Later(value -> {
                log += value
                return Task.CompletedTask
            }, "d")
            return log
        }),
        ("own-rule-for-a-rebuild", () -> {
            var value = 1
            let page = Page(() -> Cell.Mount[int32, Even](value))
            let host = Show(page)
            var log = Shown(host)
            for next in []int32{ 3, 4 } {
                value = next
                page.Redraw()
                host.RenderFrame()
                log += " ${Shown(host)}"
            }
            return log
        }),
        ("context-of-a-given-window", () -> {
            let context = Context[string]("none")
            let host = Show(() -> Text(context.ReadOrDefault()))
            let window = host.Window!!
            let before = Join(context.ReadOrDefault(window), context.HasValue(window))
            context.Set(window, "set")
            host.RenderFrame()
            return Join(before, context.Read(window), Shown(host), context.Clear(window), context.HasValue(window))
        }),
        ("draw-many-at-once", () -> Colors(() -> Shape((p, _) -> {
            p.FillRects([]ElementRect{ ElementRect(0, 0, 10, 10), ElementRect(20, 0, 10, 10) }, Red)
            p.FillCircles([]Point{ Point(45, 5), Point(65, 5) }, 5, Blue)
            p.Fill = Red
            p.Capsule(ElementRect(80, 0, 20, 10))
            p.FillRule = FillRule.EvenOdd
        }){ Width = 100, Height = 100 }, 5, 5, 15, 5, 25, 5, 45, 5, 65, 5, 90, 5, 81, 1)),
        ("mounts-with-a-key", () -> {
            Named.Count = 0
            Show(() -> Column(Cell.Mount[Named]("a"), Cell.Mount(() -> Named{}, "b")))
            return "${Named.Count}"
        }),
        ("handle-to-the-end-sideways", () -> {
            let box = ElementHandle{}
            let host = Show(() -> Container{ Handle: box, Width: 100, Height: 50, OverflowX: Overflow.Scroll, AlignItems: AlignItems.Start, Container{ Width: 500, Height: 10, FlexShrink: 0 } })
            let before = box.IsAtEndX
            box.JumpTo(400)
            host.RenderFrame()
            return Join(before, box.IsAtEndX, box.IsScrollSettling, N(box.ScrollOffset.X))
        })
    }

    private func EmbeddedInput(out host HeadlessWindowHost, out editor TextEditorController, log Action[string]) {
        let controller = TextEditorController("ab")
        host = Show(() -> TextEditor(controller){ AutoFocus = true, Height = 50 })
        host.RenderFrame()
        controller.Selection = TextSelection(TextPosition(1), TextPosition(1))
        host.Input.EditorChanged += _ -> log("")
        editor = controller
    }
}

class Watcher(log List[string]) : VirtualSource {
    func State(current VirtualState?) VirtualState -> current ?? Watcher.Rows(log)

    class Rows(log List[string]) : VirtualState {
        override func NeedsRealize(viewport VirtualViewport) bool -> log.Count < 3

        override func Realize(viewport VirtualViewport, output VirtualOutput) {
            log.Add(Join(viewport.Size.Width, viewport.Size.Height, viewport.PixelScale, viewport.ScrollOffset.Y, viewport.RowGap, viewport.ColumnGap, viewport.Direction, viewport.Wrap, viewport.ChildCount, viewport.FocusedChild, viewport.VisibleAnchor == nil))
            output.ContentSize = LayoutSize(100, 50)
            output.ItemCount = 1
            output.Add(VirtualItem("row", 0, 0, 0, Text("row"), 100, 50))
        }

        override func OffsetOf(viewport VirtualViewport, key string) Point? -> nil
        override func BoundsOf(viewport VirtualViewport, key string) ElementRect? -> nil
    }
}

class Caller : Cell {
    protected override func Build() Blob -> Container{}
    func One(action Action[string], value string) { Dispatch(action, value) }
    func Two(action Action[string, int32], first string, second int32) { Dispatch(action, first, second) }
    func Later(action Func[Task]) { DispatchAsync(action) }
    func Later(action Func[string, Task], value string) { DispatchAsync(action, value) }
}

// Builds again only for an even number.
class Even : Cell[int32] {
    protected override func ShouldRebuild(previous int32, next int32) bool -> next % 2 == 0
    protected override func Build() Blob -> Text("$Props")
}

class Named : Cell {
    shared {
        var Count int32
    }

    protected override func Mounted() { Count++ }
    protected override func Build() Blob -> Container{}
}
