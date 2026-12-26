package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq

shared class Inputs {
    // Records what each element gets.
    private func Log(build Func[Action[string], Blob], act Action[HeadlessWindowHost]) string {
        let log = List[string]{}
        let host = Show(() -> build(log.Add))
        act(host)
        return string.Join(" ", log)
    }

    private func Pad(change Action[Container]) Container {
        let pad = Container{ Width: 200, Height: 200 }
        change(pad)
        return pad
    }

    private func Touch(host HeadlessWindowHost, id int64, x float64, y float64) { host.Input.PointerPress(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 1) }

    private func TouchMove(host HeadlessWindowHost, id int64, x float64, y float64) { host.Input.PointerMove(id, PointerDevice.Touch, x, y, KeyModifiers.None, 1) }

    private func TouchEnd(host HeadlessWindowHost, id int64, x float64, y float64) { host.Input.PointerRelease(id, PointerDevice.Touch, x, y, PointerButton.Primary, KeyModifiers.None, 0) }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("click-order", () -> Log(log -> Container{ OnPointerDown: _ -> log("parent-down"), OnPointerUp: _ -> log("parent-up"), OnClick: () -> log("parent-click"), Button(() -> log("click")){ Width = 50, Height = 50, OnPointerDown = _ -> log("down"), OnPointerUp = _ -> log("up") } },
            host -> Click(host, 10, 10))),
        ("click-outside-the-press", () -> Log(log -> Button(() -> log("click")){ Width = 50, Height = 50 }, host -> {
            Down(host, 10, 10)
            Move(host, 100, 100)
            Up(host, 100, 100)
            Down(host, 10, 10)
            Up(host, 12, 12)
        })),
        ("click-with-other-buttons", () -> Log(log -> Button(() -> log("click")){ Width = 50, Height = 50, OnPointerDown = e -> log("${e.Button}/${e.Buttons}") }, host -> {
            for button in []PointerButton{ PointerButton.Secondary, PointerButton.Middle, PointerButton.Back } {
                Down(host, 10, 10, button: button)
                Up(host, 10, 10, button: button)
            }
        })),
        ("click-inside-a-link", () -> Log(log -> Button(() -> log("outer"), Button(() -> log("inner")){ Width = 20, Height = 20 }){ Width = 50, Height = 50 }, host -> {
            Click(host, 25, 25)
            Click(host, 45, 45)
        })),
        ("click-under-a-disabled-child", () -> Log(log -> Container{ Width: 100, Height: 100, OnClick: () -> log("click"), OnPointerDown: e -> log("down:${e.IsFromInteractiveChild}"), OnPointerEnter: _ -> log("enter"), Button(() -> log("child")){ Disabled = true, Width = 50, Height = 50 } }, host -> Click(host, 10, 10))),
        ("click-count", () -> Log(log -> Pad(pad -> pad.OnPointerDown = e -> log("${e.ClickCount}")), host -> {
            Click(host, 10, 10)
            Click(host, 10, 10)
            Click(host, 10, 10)
            Click(host, 100, 100)
        })),
        ("prevent-the-click", () -> Log(log -> Container(Button(() -> log("click")){ Width = 50, Height = 50, OnPointerUp = e -> e.PreventDefault() }, Button(() -> log("click")){ Width = 50, Height = 50, OnPointerDown = e -> e.PreventDefault() }), host -> {
            Click(host, 10, 10)
            Click(host, 10, 60)
        })),
        ("stop-the-press", () -> Log(log -> Container{ Width: 100, Height: 100, OnPointerDown: _ -> log("parent"), OnPointerDrag: e -> log("drag:${e.Phase}"), OnClick: () -> log("click"), Container{ Width: 50, Height: 50, OnPointerDown: e -> {
            log("child")
            e.StopPropagation()
        } } },
            host -> {
                Click(host, 10, 10)
                Down(host, 10, 10)
                Move(host, 30, 10)
                Up(host, 30, 10)
            })),
        ("pointer-positions", () -> Log(log -> Container{ Padding: 20, Container{ Width: 50, Height: 50, OnPointerDown: e -> log("${N(e.Position.X)},${N(e.Position.Y)} ${N(e.WindowPosition.X)},${N(e.WindowPosition.Y)} ${e.Device} ${e.IsPrimary} ${N(e.Pressure)}") } }, host -> Down(host, 25, 30))),
        ("pointer-in-a-turned-box", () -> Log(log -> Container{ Width: 100, Height: 50, Margin: 50, Transform: Transform.Rotation(90), OnPointerDown: e -> log("${N(e.Position.X)},${N(e.Position.Y)}") }, host -> {
            Down(host, 100, 30)
            Up(host, 100, 30)
            Down(host, 55, 75)
        })),
        ("pointer-enter-and-leave", () -> Log(log -> Container{ Width: 100, Height: 100, OnPointerEnter: _ -> log("+parent"), OnPointerLeave: _ -> log("-parent"), OnPointerMove: _ -> log("move"), Container{ Width: 50, Height: 50, OnPointerEnter: _ -> log("+child"), OnPointerLeave: _ -> log("-child") } },
            host -> {
                Move(host, 80, 80)
                Move(host, 10, 10)
                Move(host, 300, 200)
            })),
        ("pointer-capture", () -> Log(log -> Row(Pad(pad -> {
            pad.OnPointerDown = e -> e.Capture()
            pad.OnPointerMove = e -> log("${N(e.Position.X)}")
            pad.OnPointerUp = _ -> log("up")
        }), Pad(pad -> pad.OnPointerMove = _ -> log("other"))), host -> {
            Down(host, 10, 10)
            Move(host, 300, 10)
            Up(host, 300, 10)
            Move(host, 310, 10)
        })),
        ("pointer-cancel", () -> Log(log -> Pad(pad -> {
            pad.OnPointerDown = _ -> log("down")
            pad.OnPointerCancel = _ -> log("cancel")
            pad.OnClick = () -> log("click")
        }), host -> {
            Down(host, 10, 10, PointerDevice.Touch)
            host.Input.PointerCancel(1, PointerDevice.Touch)
            host.RenderFrame()
            Up(host, 10, 10, PointerDevice.Touch)
        })),
        ("pointer-hits-the-round-shape", () -> Log(log -> Container{ Width: 100, Height: 100, BorderRadius: 50, OnPointerDown: _ -> log("hit") }, host -> {
            Down(host, 3, 3)
            Up(host, 3, 3)
            Down(host, 50, 50)
        })),
        ("pointer-hits-the-top-element", () -> Log(log -> Container(Container{ Position: PositionType.Absolute, Width: 50, Height: 50, ZIndex: 1, OnPointerDown: _ -> log("top") }, Container{ Position: PositionType.Absolute, Width: 50, Height: 50, OnPointerDown: _ -> log("below") }), host -> Down(host, 10, 10))),
        ("pointer-outside-the-clip", () -> Log(log -> Container{ Width: 50, Height: 50, Overflow: Overflow.Hidden, Container{ Width: 100, Height: 100, FlexShrink: 0, OnPointerDown: _ -> log("hit") } }, host -> {
            Down(host, 70, 10)
            Up(host, 70, 10)
            Down(host, 10, 10)
        })),
        ("pointer-passes-a-plain-box", () -> Log(log -> Container(Container{ Position: PositionType.Absolute, Width: 50, Height: 50, OnPointerDown: _ -> log("below") }, Container{ Position: PositionType.Absolute, Width: 50, Height: 50, BackgroundColor: Color.Black }), host -> Down(host, 10, 10))),
        ("hit-test-self", () -> Log(log -> Container(Container{ Position: PositionType.Absolute, Width: 50, Height: 50, OnPointerDown: _ -> log("below") }, Container{ Position: PositionType.Absolute, Width: 50, Height: 50, HitTestSelf: true }), host -> Down(host, 10, 10))),
        ("wheel", () -> Log(log -> Container{ OnWheel: _ -> log("parent"), Pad(pad -> pad.OnWheel = e -> {
            log("${Math.Sign(e.Delta.X)},${Math.Sign(e.Delta.Y)} ${N(e.Position.X)}")
        }) }, host -> Wheel(host, 10, 10, 0, -1))),
        ("wheel-prevented", () -> {
            let box = ElementHandle{}
            let host = Show(() -> Container{ Handle: box, Width: 100, Height: 100, OverflowY: Overflow.Scroll, Container{ Width: 100, Height: 500, FlexShrink: 0, OnWheel: e -> e.PreventDefault() } })
            Wheel(host, 10, 10, 0, -1)
            return N(box.ScrollOffset.Y)
        }),
        ("drag", () -> Log(log -> Pad(pad -> pad.OnPointerDrag = e -> log("${e.Phase}:${N(e.Translation.X)}:${N(e.Delta.X)}")), host -> {
            Down(host, 10, 10)
            Move(host, 11, 10)
            Move(host, 30, 10)
            Move(host, 40, 10)
            Up(host, 40, 10)
        })),
        ("drag-along-one-axis", () -> Log(log -> Pad(pad -> {
            pad.PointerDragAxis = LayoutAxis.Horizontal
            pad.PointerDragThreshold = 10
            pad.OnPointerDrag = e -> log("${e.Phase}")
        }), host -> {
            Down(host, 10, 10)
            Move(host, 10, 100)
            Move(host, 15, 100)
            Move(host, 30, 100)
            Up(host, 30, 100)
        })),
        ("drag-prevents-the-click", () -> Log(log -> Pad(pad -> {
            pad.OnPointerDrag = _ -> { }
            pad.OnClick = () -> log("click")
        }), host -> {
            Down(host, 10, 10)
            Move(host, 50, 10)
            Up(host, 50, 10)
            Click(host, 10, 10)
        })),
        ("drag-canceled", () -> Log(log -> Pad(pad -> pad.OnPointerDrag = e -> log("${e.Phase}:${e.Reason}")), host -> {
            Down(host, 10, 10)
            Move(host, 50, 10)
            host.Input.FocusLost()
            host.RenderFrame()
        })),
        ("drop", () -> Log(log -> Row(
            Pad(pad -> pad.DragSource = DragSource(_ -> DragData("item", DragEffect.Copy | DragEffect.Move), e -> log("end:${e.Kind}:${e.Effect}"))),
            Pad(pad -> pad.DropTarget = DropTarget(e -> string(e.Data.Value) == "item" ? DragEffect.Copy : DragEffect.None, e -> {
                if e.Kind != DragEventKind.Move { log("${e.Kind}:${N(e.Position.X)}") }
            }))),
            host -> {
                Down(host, 10, 10)
                Move(host, 100, 10)
                Move(host, 250, 10)
                Move(host, 260, 10)
                Up(host, 260, 10)
            })),
        ("drop-both-effects", () -> Log(log -> Row(Pad(pad -> pad.DragSource = DragSource(_ -> DragData("item", DragEffect.Copy | DragEffect.Move), e -> log("${e.Effect}"))), Pad(pad -> pad.DropTarget = DropTarget(_ -> DragEffect.Copy | DragEffect.Move))),
            host -> {
                Down(host, 10, 10)
                Move(host, 100, 10)
                Move(host, 250, 10)
                Up(host, 250, 10)
            })),
        ("drop-refused", () -> Log(log -> Row(Pad(pad -> pad.DragSource = DragSource(_ -> DragData("item", DragEffect.Move), e -> log("end:${e.Kind}"))), Pad(pad -> pad.DropTarget = DropTarget(_ -> DragEffect.Copy, _ -> log("changed")))),
            host -> {
                Down(host, 10, 10)
                Move(host, 100, 10)
                Move(host, 250, 10)
                Up(host, 250, 10)
            })),
        ("drop-on-the-parent", () -> Log(log -> {
            let target = (stops bool) -> Container{ Width: 100, Height: 200, DropTarget: DropTarget(_ -> DragEffect.Copy, e -> {
                if e.Kind == DragEventKind.Drop { log("parent:$stops") }
            }), Pad(pad -> {
                pad.Width = 50
                pad.Height = 50
                pad.DropTarget = DropTarget(_ -> DragEffect.None, nil, stops)
            }) }
            return Row(Pad(pad -> pad.DragSource = DragSource(_ -> DragData("item", DragEffect.Copy))), target(false), target(true))
        }, host -> {
            for x in []int32{ 210, 310 } {
                Down(host, 10, 10)
                Move(host, 100, 10)
                Move(host, x, 10)
                Up(host, x, 10)
            }
        })),
        ("drop-with-the-keyboard", () -> {
            let from = ElementHandle{}
            let to = ElementHandle{}
            var log = ""
            let host = Show(() -> Row(
                Container{ Handle: from, Width: 50, Height: 50, DragSource: DragSource(e -> {
                    log += "start:${e.IsPointer} "
                    return DragData("item", DragEffect.Copy)
                }, e -> log += "end:${e.Kind}") },
                Container{ Handle: to, Width: 50, Height: 50, DropTarget: DropTarget(_ -> DragEffect.Copy, e -> log += "${e.Kind} ") }))
            let steps = Join(host.Input.BeginDrag(from), host.Input.UpdateDrag(to), host.Input.DropDrag(), host.Input.CancelDrag())
            return Join(steps, log)
        }),
        ("drop-after-the-source-is-gone", () -> {
            var log = ""
            let shown = State[bool](true)
            let host = Show(() -> Container(shown.Value ? Blob(Pad(pad -> pad.DragSource = DragSource(_ -> DragData("item", DragEffect.Copy), e -> log += "${e.Kind}"))) : Text("a")))
            Down(host, 10, 10)
            Move(host, 100, 10)
            shown.Value = false
            Frames(host, 2)
            return log
        }),
        ("focus-order", () -> {
            let all = []ElementHandle{ ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{} }
            let host = Show(() -> Column(Button{ Handle: all[0] }, Button{ Handle: all[1], TabStop: false }, Button{ Handle: all[2], Disabled: true }, Container{ Handle: all[3], Focusable: true }))
            var log = ""
            for _ in 0 ... 3 {
                Press(host, Key.Tab)
                log += "${Array.FindIndex(all, h -> h.IsFocused)}"
            }
            Press(host, Key.Tab, KeyModifiers.Shift)
            return Join(log, Array.FindIndex(all, h -> h.IsFocused), all[1].Focus(), all[2].Focus())
        }),
        ("focus-events", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            return Log(log -> Container{ OnFocus: _ -> log("+parent"), OnBlur: _ -> log("-parent"), Button{ Handle: a, OnFocus: _ -> log("+a"), OnBlur: _ -> log("-a") }, Button{ Handle: b, OnFocus: e -> {
                log("+b")
                e.StopPropagation()
            } } },
                host -> {
                    a.Focus()
                    host.RenderFrame()
                    b.Focus()
                    host.RenderFrame()
                    host.Window!!.Input.ClearFocus()
                    host.RenderFrame()
                })
        }),
        ("focus-is-visible-after-keys", () -> {
            let button = ElementHandle{}
            let host = Show(() -> Button{ Handle: button, Width: 50, Height: 50 })
            Click(host, 10, 10)
            let mouse = Join(button.IsFocused, button.IsFocusVisible)
            host.Window!!.Input.ClearFocus()
            Press(host, Key.Tab)
            return Join(mouse, button.IsFocused, button.IsFocusVisible)
        }),
        ("autofocus-runs-once", () -> {
            let box = ElementHandle{}
            let page = Page(() -> Column(Button{}, Container{ Handle: box, AutoFocus: true }))
            let host = Show(page)
            host.RenderFrame()
            let first = box.IsFocused
            host.Window!!.Input.ClearFocus()
            page.Redraw()
            Frames(host, 2)
            return Join(first, box.IsFocused)
        }),
        ("focus-returns-with-the-window", () -> {
            let button = ElementHandle{}
            let host = Show(() -> Row(Button{}, Button{ Handle: button }))
            button.Focus()
            host.RenderFrame()
            host.SetFocused(false)
            host.RenderFrame()
            let away = Join(button.IsFocused, host.Window!!.IsFocused)
            host.SetFocused(true)
            Frames(host, 2)
            return Join(away, button.IsFocused, host.Window!!.IsFocused)
        }),
        ("focus-by-direction", () -> {
            let all = []ElementHandle{ ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{} }
            let make = (i int32) -> Button{ Handle: all[i], Width: 50, Height: 50, FocusNavigation: i == 0 ? FocusNavigation(nil, left: all[3]) : nil }
            let host = Show(() -> Column(Row(make(0), make(1)), Row(make(2), make(3))))
            all[0].Focus()
            host.RenderFrame()
            let at = () -> {
                host.RenderFrame()
                return "${Array.FindIndex(all, h -> h.IsFocused)}"
            }
            Press(host, Key.Right)
            let off = at()
            host.Window!!.Input.DirectionalFocus = true
            var log = ""
            for key in []Key{ Key.Right, Key.Down, Key.Left, Key.Up, Key.Left } {
                Press(host, key)
                log += at()
            }
            return Join(off, log, host.Window!!.Input.MoveFocus(FocusDirection.Up), at())
        }),
        ("focus-scope", () -> {
            let outside = ElementHandle{}
            let first = ElementHandle{}
            let second = ElementHandle{}
            let isOpen = State[bool](false)
            let host = Show(() -> Column(Button{ Handle: outside }, isOpen.Value ? Container{ FocusScope: FocusScopeOptions(true), Button{ Handle: first }, Button{ Handle: second } } : Container{}))
            outside.Focus()
            host.RenderFrame()
            isOpen.Value = true
            Frames(host, 2)
            var log = "${first.IsFocused}"
            Press(host, Key.Tab)
            Press(host, Key.Tab)
            log += " ${first.IsFocused} ${outside.Focus()}"
            isOpen.Value = false
            Frames(host, 2)
            return Join(log, outside.IsFocused)
        }),
        ("focus-target", () -> {
            let owner = ElementHandle{}
            let a = ElementHandle{}
            let b = ElementHandle{}
            let host = Show(() -> Container{ Handle: owner, Focusable: true, FocusTarget: a, BackgroundColor: Color.White, Container{ Handle: a, Width: 50, Height: 50, FocusStyle: Style{ BackgroundColor: Color.Rgb(255, 0, 0) } }, Container{ Handle: b, Width: 50, Height: 50, FocusStyle: Style{ BackgroundColor: Color.Rgb(0, 0, 255) } } })
            Press(host, Key.Tab)
            var picture = host.Capture()
            let before = Join(Pixel(picture, 10, 10), Pixel(picture, 10, 60))
            owner.SetFocusTarget(b)
            host.RenderFrame()
            picture = host.Capture()
            return Join(before, Pixel(picture, 10, 10), Pixel(picture, 10, 60), owner.IsFocused, b.IsFocused, b.IsFocusVisible)
        }),
        ("keys-that-click", () -> string.Join(" ", []Key{ Key.Enter, Key.KeypadEnter, Key.Space, Key.Select, Key.GamepadA, Key.A }.Select(key -> {
            var clicks = 0
            let host = Show(() -> Container{ AutoFocus: true, Width: 50, Height: 50, OnClick: () -> clicks++ })
            host.RenderFrame()
            Press(host, key)
            return "$key:$clicks"
        }))),
        ("escape-cancels-a-held-key", () -> {
            var clicks = 0
            let host = Show(() -> Button(() -> clicks++){ AutoFocus = true })
            host.RenderFrame()
            host.Input.KeyPress(Key.Space, KeyModifiers.None)
            host.Input.KeyPress(Key.Escape, KeyModifiers.None)
            host.Input.KeyRelease(Key.Escape)
            host.Input.KeyRelease(Key.Space)
            host.RenderFrame()
            return "$clicks"
        }),
        ("activate", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let c = ElementHandle{}
            var clicks = 0
            let host = Show(() -> Row(Container{ Handle: a, OnClick: () -> clicks++ }, Button(() -> clicks += 10){ Handle = b, Disabled = true }, Container{ Handle: c }))
            return Join(a.Activate(), b.Activate(), c.Activate(), clicks)
        }),
        ("key-order", () -> {
            var log = ""
            let host = Show(() -> Container{ OnKeyDown: _ -> {
                log += "parent "
                return false
            }, Container{ AutoFocus: true, OnKeyDown: _ -> {
                log += "child "
                return false
            }, OnKeyUp: _ -> {
                log += "up"
                return false
            } } })
            host.Window!!.Input.PreviewKeyPressed += (_, _) -> {
                log += "preview "
                return false
            }
            host.Window!!.Input.KeyPressed += (_, _) -> log += "window "
            host.RenderFrame()
            Press(host, Key.A)
            return log
        }),
        ("key-is-handled", () -> Log(log -> Container{ OnKeyDown: e -> {
            log("${e.Key}")
            return false
        }, Container{ AutoFocus: true, OnKeyDown: e -> e.Key == Key.A } }, host -> {
            host.RenderFrame()
            Press(host, Key.A)
            Press(host, Key.B)
        })),
        ("key-modifiers-and-repeat", () -> {
            let log = List[string]{}
            let host = Show(() -> Container{ AutoFocus: true, OnKeyDown: e -> {
                log.Add(Join(e.Is(Key.S, KeyModifiers.Primary), e.Is(Key.S, KeyModifiers.Primary, repeat: true), e.Repeat))
                return true
            } })
            host.RenderFrame()
            host.Input.KeyPress(Key.S, KeyModifiers.Primary)
            Wait(host, () -> log.Count > 1)
            host.Input.KeyRelease(Key.S)
            host.RenderFrame()
            return Join(log[0], "|", log[1])
        }),
        ("key-with-a-platform-code", () -> Log(log -> Container{ AutoFocus: true, OnKeyDown: e -> {
            log("${e.Key}:${e.PlatformCode}:${e.IsComposing}:${e.TargetEditsText}")
            return true
        } }, host -> {
            host.RenderFrame()
            host.Input.KeyPress(Key.Unknown, KeyModifiers.None, 77)
            host.RenderFrame()
        })),
        ("input-state", () -> {
            let host = Show(() -> TextEntry{ Width: 100, Height: 30 })
            let input = host.Window!!.Input
            let before = Join(input.EditsText, input.PointerPosition == nil)
            Move(host, 10, 10)
            Down(host, 10, 10)
            let held = input.PointerButtons
            Up(host, 10, 10)
            host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift)
            host.RenderFrame()
            return Join(before, input.EditsText, N(input.PointerPosition!!.X), held, input.PointerButtons, input.Modifiers == KeyModifiers.Shift)
        }),
        ("text-input-client", () -> Log(log -> Container{ AutoFocus: true, Width: 50, Height: 20, Ime: TextIme(log, e -> log("compose:${e.Text}:${e.SelectionStart}"), () -> log("cancel")) }, host -> {
            host.RenderFrame()
            host.Input.SetComposition("ab", 1, 0)
            host.RenderFrame()
            host.Input.CancelComposition()
            host.RenderFrame()
            host.Input.CommitText("x")
            host.RenderFrame()
        })),
        ("gesture-pan", () -> {
            var pan = ""
            let gesture = PanGesture(e -> pan += "${e.Phase}:${N(e.Translation.X)} ")
            Gesture(gesture, host -> {
                Touch(host, 1, 10, 10)
                TouchMove(host, 1, 30, 10)
                TouchMove(host, 1, 50, 10)
                TouchEnd(host, 1, 50, 10)
            })
            return pan.TrimEnd()
        }),
        ("gesture-pinch", () -> {
            let log = List[string]{}
            let gesture = TransformGesture(e -> log.Add("${e.Phase}:${N(e.Scale)}:${N(e.RotationRadians ?? 0)}:${e.Source}"))
            Gesture(gesture, host -> {
                Touch(host, 1, 50, 100)
                Touch(host, 2, 100, 100)
                TouchMove(host, 2, 150, 100)
                TouchMove(host, 2, 50, 200)
                TouchEnd(host, 2, 50, 200)
                TouchEnd(host, 1, 50, 100)
            })
            return Join(log[0], log[^1], log.Any(line -> line.Contains(":2:0:")), log.Any(line -> line.Contains(":2:1.57:")))
        }),
        ("gesture-long-press", () -> {
            var log = ""
            let gesture = LongPressGesture(e -> log += "${e.Phase} ", TimeSpan.FromMilliseconds(30))
            Gesture(gesture, host -> {
                Touch(host, 1, 10, 10)
                host.RenderFrame()
                Wait(host, () -> log != "")
                TouchEnd(host, 1, 10, 10)
            })
            return Join(gesture.Duration.TotalMilliseconds, log.TrimEnd(), LongPressGesture(_ -> { }).Duration.TotalMilliseconds)
        }),
        ("gesture-double-tap", () -> {
            var taps = 0
            Gesture(DoubleTapGesture(_ -> taps++), host -> {
                for _ in 0 ... 2 {
                    Touch(host, 1, 10, 10)
                    host.RenderFrame()
                    TouchEnd(host, 1, 10, 10)
                    host.RenderFrame()
                }
            })
            return "$taps"
        }),
        ("gesture-canceled-by-code", () -> {
            var log = ""
            let box = ElementHandle{}
            let gesture = PanGesture(e -> log += "${e.Phase}:${e.Reason} ")
            let host = Show(() -> Pad(pad -> {
                pad.Handle = box
                pad.Gestures = []GestureRecognizer{ gesture }
            }))
            Touch(host, 1, 10, 10)
            TouchMove(host, 1, 50, 10)
            host.RenderFrame()
            let canceled = box.CancelGestures()
            host.RenderFrame()
            return Join(canceled, log.TrimEnd())
        }),
        ("touch-scroll", () -> {
            let box = ElementHandle{}
            var clicks = 0
            let host = Show(() -> Container{ Handle: box, Width: 100, Height: 100, OverflowY: Overflow.Scroll, Button(() -> clicks++){ Width = 100, Height = 1000, FlexShrink = 0 } })
            Touch(host, 1, 50, 90)
            host.RenderFrame()
            for var y = 80; y >= 40; y -= 10 {
                TouchMove(host, 1, 50, y)
                host.RenderFrame()
            }
            let held = box.ScrollOffset.Y
            TouchEnd(host, 1, 50, 40)
            host.RenderFrame()
            return Join(held > 30 && held <= 50, clicks)
        }),
        ("back-and-forward", () -> {
            var log = ""
            let host = Show(Page{})
            let window = host.Window!!
            using let first = window.RegisterNavigation(NavigationHandler{ OnBack: () -> log += "first " })
            let second = window.RegisterNavigation(NavigationHandler(() -> true, () -> log += "second ", () -> false, () -> log += "forward "))
            let can = Join(window.CanNavigateBack, window.CanNavigateForward, window.TryNavigateBack(), window.TryNavigateForward())
            Press(host, Key.BrowserBack)
            second.Dispose()
            Down(host, 10, 10, button: PointerButton.Back)
            Up(host, 10, 10, button: PointerButton.Back)
            return Join(can, log.TrimEnd())
        }),
        ("cursor-and-selection-by-code", () -> {
            let text = ElementHandle{}
            let host = Show(() -> Text("one two three"){ Handle = text, Selectable = true, FontFamily = "Test" })
            text.SelectText(4, 7)
            host.RenderFrame()
            let some = host.Window!!.Input.SelectedText
            host.Window!!.Input.Execute(TextCommand(TextCommandKind.SelectAll))
            return Join(some, "|", host.Window!!.Input.SelectedText, "|", host.Window!!.Input.Selection!!.Active.Offset)
        }),
        ("selection-across-elements", () -> {
            let host = Show(() -> Column(Row(Text("ab"){ Selectable = true, FontFamily = "Test", Width = 100 }, Text("cd"){ Selectable = true, FontFamily = "Test" }), Text("ef"){ Selectable = true, FontFamily = "Test" }))
            Move(host, 1, 5)
            Down(host, 1, 5)
            Move(host, 390, 30)
            Up(host, 390, 30)
            return host.Window!!.Input.SelectedText.Replace("\t", "<tab>").Replace("\n", "<line>")
        })
    }

    // Runs touches over a box with one gesture.
    private func Gesture(gesture GestureRecognizer, act Action[HeadlessWindowHost]) {
        let host = Show(() -> Pad(pad -> pad.Gestures = []GestureRecognizer{ gesture }))
        act(host)
        host.RenderFrame()
    }
}
