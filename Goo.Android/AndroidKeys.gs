package Goo.Android

import Android.Views
import Goo

internal shared class AndroidKeys {
    internal func Map(key Keycode) Key -> switch key {
        case >= Keycode.A and <= Keycode.Z: Key.A + (key - Keycode.A)
        case >= Keycode.Num0 and <= Keycode.Num9: Key.Number0 + (key - Keycode.Num0)
        case >= Keycode.F1 and <= Keycode.F12: Key.F1 + (key - Keycode.F1)
        case >= Keycode.F13 and <= Keycode.F24: Key.F13 + (key - Keycode.F13)
        case >= Keycode.Numpad0 and <= Keycode.Numpad9: Key.Keypad0 + (key - Keycode.Numpad0)
        case Keycode.Enter: Key.Enter
        case Keycode.NumpadEnter: Key.KeypadEnter
        case Keycode.NumpadDot: Key.KeypadDecimal
        case Keycode.NumpadDivide: Key.KeypadDivide
        case Keycode.NumpadMultiply: Key.KeypadMultiply
        case Keycode.NumpadSubtract: Key.KeypadSubtract
        case Keycode.NumpadAdd: Key.KeypadAdd
        case Keycode.NumpadEquals: Key.KeypadEqual
        case Keycode.Del: Key.Backspace
        case Keycode.ForwardDel: Key.Delete
        case Keycode.Insert: Key.Insert
        case Keycode.Tab: Key.Tab
        case Keycode.Escape: Key.Escape
        case Keycode.Back or Keycode.NavigateOut: Key.BrowserBack
        case Keycode.Forward: Key.BrowserForward
        case Keycode.Refresh: Key.BrowserRefresh
        case Keycode.Search: Key.BrowserSearch
        case Keycode.DpadLeft: Key.Left
        case Keycode.DpadRight: Key.Right
        case Keycode.DpadUp: Key.Up
        case Keycode.DpadDown: Key.Down
        case Keycode.DpadCenter or Keycode.NavigateIn: Key.Select
        case Keycode.MoveHome: Key.Home
        case Keycode.MoveEnd: Key.End
        case Keycode.PageUp: Key.PageUp
        case Keycode.PageDown: Key.PageDown
        case Keycode.CapsLock: Key.CapsLock
        case Keycode.ScrollLock: Key.ScrollLock
        case Keycode.NumLock: Key.NumLock
        case Keycode.Sysrq: Key.PrintScreen
        case Keycode.Break: Key.Pause
        case Keycode.ShiftLeft: Key.ShiftLeft
        case Keycode.ShiftRight: Key.ShiftRight
        case Keycode.CtrlLeft: Key.ControlLeft
        case Keycode.CtrlRight: Key.ControlRight
        case Keycode.AltLeft: Key.AltLeft
        case Keycode.AltRight: Key.AltRight
        case Keycode.MetaLeft: Key.SuperLeft
        case Keycode.MetaRight: Key.SuperRight
        case Keycode.Menu: Key.Menu
        case Keycode.Space: Key.Space
        case Keycode.Comma: Key.Comma
        case Keycode.Period: Key.Period
        case Keycode.Minus: Key.Minus
        case Keycode.Equals: Key.Equal
        case Keycode.Semicolon: Key.Semicolon
        case Keycode.Apostrophe: Key.Apostrophe
        case Keycode.Slash: Key.Slash
        case Keycode.Backslash: Key.BackSlash
        case Keycode.LeftBracket: Key.LeftBracket
        case Keycode.RightBracket: Key.RightBracket
        case Keycode.Grave: Key.GraveAccent
        case Keycode.Yen: Key.World1
        case Keycode.Ro: Key.World2
        case Keycode.MediaPlayPause: Key.MediaPlayPause
        case Keycode.MediaPlay: Key.MediaPlay
        case Keycode.MediaPause: Key.MediaPause
        case Keycode.MediaStop: Key.MediaStop
        case Keycode.MediaNext: Key.MediaNext
        case Keycode.MediaPrevious: Key.MediaPrevious
        case Keycode.MediaRewind: Key.MediaRewind
        case Keycode.MediaFastForward: Key.MediaFastForward
        case Keycode.ButtonA: Key.GamepadA
        case Keycode.ButtonB: Key.GamepadB
        case Keycode.ButtonX: Key.GamepadX
        case Keycode.ButtonY: Key.GamepadY
        case Keycode.ButtonL1: Key.GamepadL1
        case Keycode.ButtonR1: Key.GamepadR1
        case Keycode.ButtonL2: Key.GamepadL2
        case Keycode.ButtonR2: Key.GamepadR2
        case Keycode.ButtonStart: Key.GamepadStart
        case Keycode.ButtonSelect: Key.GamepadSelect
        case Keycode.ButtonThumbl: Key.GamepadThumbLeft
        case Keycode.ButtonThumbr: Key.GamepadThumbRight
        default: Key.Unknown
    }
}
