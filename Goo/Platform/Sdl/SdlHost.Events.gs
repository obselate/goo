package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
internal data struct SdlPinchEventNative(
  Type uint32, Reserved uint32, Timestamp uint64, Scale float32, WindowId uint32) {

  shared {
    internal const BeginType uint32 = uint32(SDLEventType.PinchBegin)
    internal const UpdateType uint32 = uint32(SDLEventType.PinchUpdate)
    internal const EndType uint32 = uint32(SDLEventType.PinchEnd)
    private var pinchWindowId uint32

    internal func Matches(type uint32) bool -> type >= BeginType && type <= EndType
    internal func Read(value SDLEvent) SdlPinchEventNative ->
      MemoryMarshal.Read[SdlPinchEventNative](MemoryMarshal.AsBytes[SDLEvent](
        MemoryMarshal.CreateReadOnlySpan[SDLEvent](in value, 1)))

    internal func WindowIdFor(value SDLEvent) uint32 {
      let p = Read(value)
      if p.Type == BeginType {
        pinchWindowId = p.WindowId
        if pinchWindowId == 0u {
          let f = SDL.SDL_GetMouseFocus()
          if !f.IsNull { pinchWindowId = SDL.GetWindowID(f) }
        }
      }
      let res = pinchWindowId
      if p.Type == EndType { pinchWindowId = 0u }
      return res
    }
  }
}

internal unsafe partial class SdlHost {
  shared {
    private let keys40 []Key = []Key{
      Key.Enter, Key.Escape, Key.Backspace, Key.Tab, Key.Space, Key.Minus, Key.Equal,
      Key.LeftBracket, Key.RightBracket, Key.BackSlash, Key.Unknown, Key.Semicolon,
      Key.Apostrophe, Key.GraveAccent, Key.Comma, Key.Period, Key.Slash, Key.CapsLock,
    }
    private let keys70 []Key = []Key{
      Key.PrintScreen, Key.ScrollLock, Key.Pause, Key.Insert, Key.Home, Key.PageUp,
      Key.Delete, Key.End, Key.PageDown,
    }
    private let keysMod []Key = []Key{
      Key.ControlLeft, Key.ShiftLeft, Key.AltLeft, Key.SuperLeft,
      Key.ControlRight, Key.ShiftRight, Key.AltRight, Key.SuperRight,
    }
  }

  public event Pinch Action[GestureInputKind, float32, float32, float32]
  private var liveExposedHandled bool
  private var liveExposedTimestamp uint64
  private var waylandTitlebarClickTs uint64
  private var waylandTitlebarClickX int32
  private var waylandTitlebarClickY int32
  private var prevPinchScale float32 = 1.0F
  private var pinchX float32
  private var pinchY float32

  private data struct TouchContactKey(TouchId int64, FingerId int64) { }

  private func RaiseExposed(resetPacing bool = false) {
    if occlusionSupported { OcclusionChanged?.Invoke(WindowOcclusion.Unoccluded) }
    RefreshDisplayPacing(resetPacing)
    Exposed?.Invoke()
  }

  internal func QueuePresentationExpose() {
    if disposed || windowId == 0u { return }
    var ev = SDLEvent{}
    ev.Window.Type = SDLEventType.WindowExposed
    ev.Window.WindowID = windowId
    SDL.PeepEvents(&ev, 1, SDLEventAction.Addevent, 0u, 0u)
    SdlRuntime.Wake()
  }

  private func NotifyLiveExposed(timestamp uint64) {
    liveExposedHandled = true
    liveExposedTimestamp = timestamp
    RaiseExposed(false)
  }

  private func EmitButton(down bool, id int64, dev PointerDevice, x float32, y float32,
    btn PointerButton, btns PointerButtons, p float32, mods KeyModifiers) {
    if down { PointerPressed?.Invoke(id, dev, x, y, btn, btns, p, mods) }
    else { PointerReleased?.Invoke(id, dev, x, y, btn, btns, p, mods) }
  }

  private func Dispatch(ev SDLEvent) {
    using let _ = CallbackScope(CallbackContext)
    let t = SDLEventType(ev.Type)
    if t == SDLEventType.SystemThemeChanged || t == SDLEventType.LocaleChanged {
      if t == SDLEventType.LocaleChanged { preferredLocalesRead = false }
      let _ = RefreshPreferences(true)
      return
    }
    if t == SDLEventType.Quit || t == SDLEventType.Terminating {
      pendingEvents = true
      RequestClose(t == SDLEventType.Terminating || SdlRuntime.HasWaylandDisplayError()
        ? WindowCloseReason.Terminating : WindowCloseReason.WindowRequest)
      return
    }
    if t >= SDLEventType.DisplayFirst && t <= SDLEventType.DisplayLast {
      pendingEvents = true
      RefreshDisplayPacingForDisplay(ev.Window.WindowID)
      if (t == SDLEventType.DisplayMoved || t == SDLEventType.DisplayDesktopModeChanged
        || t == SDLEventType.DisplayUsableBoundsChanged)
        && ev.Window.WindowID == SDL.GetDisplayForWindow(window) { DisplayChanged?.Invoke() }
      return
    }
    if t >= SDLEventType.WindowFirst && t <= SDLEventType.WindowLast {
      if ev.Window.WindowID == windowId {
        pendingEvents = true
        DispatchWindow(t, ev.Window)
      }
      return
    }
    pendingEvents = true
    let mods = MapModifiers(SdlRuntime.EventModifierMask)
    if t >= SDLEventType.DropFile && t <= SDLEventType.DropPosition {
      if ev.Drop.WindowID == windowId && !IsClosing {
        NativeDropState.Dispatch(this, t, nint(ev.Drop.Data), ev.Drop.X, ev.Drop.Y, mods)
      }
      return
    }
    if SdlPinchEventNative.Matches(ev.Type) {
      DispatchPinch(ev)
      return
    }
    let isFinger = t >= SDLEventType.FingerDown && t <= SDLEventType.FingerCanceled
    if !isFinger && t != SDLEventType.PenProximityOut && ev.Window.WindowID != windowId { return }
    switch t {
      case SDLEventType.MouseMotion {
        if ev.Motion.Which < uint32.MaxValue - 1u {
          pointerButtons = MapPointerButtons(ev.Motion.State)
          PointerMoved?.Invoke(MousePointerId, PointerDevice.Mouse, ev.Motion.X, ev.Motion.Y,
            pointerButtons, MousePressure(pointerButtons), mods)
        }
      }
      case SDLEventType.MouseButtonDown or SDLEventType.MouseButtonUp {
        let mb = ev.Button
        let btn = mb.Which < uint32.MaxValue - 1u ? MapPointerButton(mb.Button) : PointerButton.None
        if btn == PointerButton.None { return }
        let down = t == SDLEventType.MouseButtonDown
        if down && hasWaylandSurface && hitTestEnabled && HandleWaylandTitlebarClick(mb, btn) { return }
        pointerButtons = down
          ? addPointerButton(pointerButtons, btn) : removePointerButton(pointerButtons, btn)
        if down { SDL.SDL_CaptureMouse(uint8(1)) }
        else if pointerButtons == PointerButtons.None { SDL.SDL_CaptureMouse(0) }
        EmitButton(down, MousePointerId, PointerDevice.Mouse, mb.X, mb.Y, btn,
          pointerButtons, MousePressure(pointerButtons), mods)
      }
      case SDLEventType.MouseWheel {
        Wheel?.Invoke(ev.Wheel.MouseX, ev.Wheel.MouseY, ev.Wheel.X, ev.Wheel.Y, mods,
          MacWheelPrecision.Consume(ev.Wheel.Timestamp, ev.Wheel.WindowID, ev.Wheel.Reserved))
      }
      case SDLEventType.FingerDown or SDLEventType.FingerMotion
        or SDLEventType.FingerUp or SDLEventType.FingerCanceled {
        let tf = ev.Tfinger
        if tf.WindowID != windowId || tf.TouchID == -1L || tf.TouchID == -2L { return }
        let key = TouchContactKey(tf.TouchID, tf.FingerID)
        let tx = tf.X * float32(LogicalWidth)
        let ty = tf.Y * float32(LogicalHeight)
        let p = NormP(tf.Pressure)
        if t == SDLEventType.FingerDown {
          EmitButton(true, GetTouchPointerId(key), PointerDevice.Touch, tx, ty,
            PointerButton.Primary, PointerButtons.Primary, p, mods)
        } else if t == SDLEventType.FingerMotion {
          if touchPointers.TryGetValue(key, out var pid) {
            PointerMoved?.Invoke(pid, PointerDevice.Touch, tx, ty, PointerButtons.Primary, p, mods)
          }
        } else if touchPointers.Remove(key, out var pid) {
          if t == SDLEventType.FingerCanceled { PointerCanceled?.Invoke(pid, PointerDevice.Touch) }
          else {
            EmitButton(false, pid, PointerDevice.Touch, tx, ty, PointerButton.Primary,
              PointerButtons.None, p, mods)
          }
        }
      }
      case SDLEventType.PenDown or SDLEventType.PenUp {
        EmitPenButton(int64(ev.Pen.Which), ev.Pen.X, ev.Pen.Y, PointerButton.Primary,
          ev.Pen.PenState, t == SDLEventType.PenDown, mods)
      }
      case SDLEventType.PenMotion {
        let pm = ev.Pen
        PointerMoved?.Invoke(int64(pm.Which), PointerDevice.Pen, pm.X, pm.Y,
          PenButtons(pm.PenState), PenPressure(int64(pm.Which)), mods)
      }
      case SDLEventType.PenAxis {
        if ev.Paxis.Axis == 0 {
          penPressures ??= Dictionary[int64, float32]()
          penPressures!![int64(ev.Paxis.Which)] = NormP(ev.Paxis.Value)
        }
      }
      case SDLEventType.PenButtonDown or SDLEventType.PenButtonUp {
        let pb = ev.Pen
        if pb.Button >= 1 && pb.Button <= 4 {
          EmitPenButton(int64(pb.Which), pb.X, pb.Y, PointerButton(int32(pb.Button) + 1),
            pb.PenState, t == SDLEventType.PenButtonDown, mods)
        }
      }
      case SDLEventType.PenProximityOut {
        if ev.Pen.WindowID == 0u || ev.Pen.WindowID == windowId {
          penPressures?.Remove(int64(ev.Pen.Which))
          PointerCanceled?.Invoke(int64(ev.Pen.Which), PointerDevice.Pen)
        }
      }
      case SDLEventType.KeyDown or SDLEventType.KeyUp {
        let k = MapKey(ev.Key.Scancode)
        let m = MapModifiers(ev.Key.Mod)
        let code = int32(ev.Key.Scancode)
        if t == SDLEventType.KeyUp { KeyReleased?.Invoke(k, m, code) }
        else if ev.Key.Repeat == 0 { KeyPressed?.Invoke(k, m, code) }
      }
      case SDLEventType.TextInput {
        if ev.Edit.Text != nint(0) {
          let text = Marshal.PtrToStringUTF8(ev.Edit.Text) ?? ""
          if text.Length != 0 { TextEntered?.Invoke(text) }
        }
      }
      case SDLEventType.TextEditing {
        let text = ev.Edit.Text != nint(0) ? (Marshal.PtrToStringUTF8(ev.Edit.Text) ?? "") : ""
        if text.Length == 0 { TextCompositionCanceled?.Invoke() }
        else {
          let (s, l) = ConvertCompositionRange(text, ev.Edit.Start, ev.Edit.Length)
          TextEditing?.Invoke(text, s, l)
        }
      }
      case SDLEventType.TextEditingCandidates {
        let ec = ev.EditCandidates
        let cands = ec.Candidates != nint(0) && ec.NumCandidates > 0
          ? [ec.NumCandidates]string : Array.Empty[string]()
        for i in 0 ... cands.Length { cands[i] = Marshal.PtrToStringUTF8((*nint(ec.Candidates))[i]) ?? "" }
        let sel = ec.SelectedCandidate >= 0 && ec.SelectedCandidate < cands.Length ? ec.SelectedCandidate : -1
        TextEditingCandidates?.Invoke(Array.AsReadOnly(cands), sel, ec.Horizontal != 0)
      }
      default { }
    }
  }

  private func HandleWaylandTitlebarClick(mb SDLMouseButtonEvent, btn PointerButton) bool {
    let hx = int32(mb.X)
    let hy = int32(mb.Y)
    if btn != PointerButton.Primary || hitTest(hx, hy) != WindowHitResult.Draggable {
      waylandTitlebarClickTs = 0uL
      return false
    }
    let ts = mb.Timestamp
    let dbl = waylandTitlebarClickTs != 0uL && ts >= waylandTitlebarClickTs
      && (ts - waylandTitlebarClickTs) <= 500_000_000uL
      && Math.Abs(hx - waylandTitlebarClickX) <= 8 && Math.Abs(hy - waylandTitlebarClickY) <= 8
    waylandTitlebarClickTs = dbl ? 0uL : ts
    waylandTitlebarClickX = hx
    waylandTitlebarClickY = hy
    if !dbl {
      let _ = BeginInteraction(WindowHitResult.Draggable)
      return true
    }
    if TitlebarBinding?.Owner.NativeTitlebarDoubleClick(float64(hx), float64(hy)) == true { return true }
    let f = SDL.GetWindowFlags(window)
    if (f & uint64(SDLWindowFlags.Resizable)) != 0uL && (f & uint64(SDLWindowFlags.Fullscreen)) == 0uL {
      if (f & uint64(SDLWindowFlags.Maximized)) != 0uL { SDL.SDL_RestoreWindow(window) }
      else { SDL.SDL_MaximizeWindow(window) }
    }
    return true
  }

  private func EmitPenButton(id int64, x float32, y float32, btn PointerButton,
    state uint32, down bool, mods KeyModifiers) {
    let btns = down ? addPointerButton(PenButtons(state), btn) : removePointerButton(PenButtons(state), btn)
    EmitButton(down, id, PointerDevice.Pen, x, y, btn, btns, PenPressure(id), mods)
  }

  private func DispatchPinch(ev SDLEvent) {
    let p = SdlPinchEventNative.Read(ev)
    if p.Type == SdlPinchEventNative.BeginType {
      var x = 0.0F
      var y = 0.0F
      SDL.SDL_GetMouseState(&x, &y)
      pinchX = x
      pinchY = y
      prevPinchScale = 1.0F
      Pinch?.Invoke(GestureInputKind.Down, pinchX, pinchY, 1.0F)
    } else if p.Type == SdlPinchEventNative.UpdateType {
      if !Single.IsFinite(p.Scale) || p.Scale <= 0.0F { return }
      let s = PlatOs.Lin ? p.Scale / prevPinchScale : p.Scale
      prevPinchScale = p.Scale
      Pinch?.Invoke(GestureInputKind.Move, pinchX, pinchY, s)
    } else {
      prevPinchScale = 1.0F
      Pinch?.Invoke(GestureInputKind.Up, pinchX, pinchY, 1.0F)
    }
  }

  private func DispatchWindow(t SDLEventType, we SDLWindowEvent) {
    if t == SDLEventType.WindowMoved || t == SDLEventType.WindowResized
      || t == SDLEventType.WindowPixelSizeChanged || t == SDLEventType.WindowMaximized
      || t == SDLEventType.WindowRestored || t == SDLEventType.WindowMouseLeave {
      PointerHoverInvalidated?.Invoke()
    }
    switch t {
      case SDLEventType.WindowMoved {
        if IsNormalPlacement(SDL.GetWindowFlags(window)) {
          normalBounds = SDLRect(we.Data1, we.Data2, normalBounds.W, normalBounds.H)
        }
        X = we.Data1
        Y = we.Data2
        Moved?.Invoke(X, Y)
        RefreshMetricsIfChanged()
      }
      case SDLEventType.WindowResized {
        if IsNormalPlacement(SDL.GetWindowFlags(window)) {
          normalBounds = SDLRect(normalBounds.X, normalBounds.Y, we.Data1, we.Data2)
        }
        if contentUnderTitlebar { RefreshMetrics() }
        else {
          LogicalWidth = we.Data1
          LogicalHeight = we.Data2
          SyncExtent(true)
        }
        RaiseMetrics()
      }
      case SDLEventType.WindowPixelSizeChanged {
        FramebufferWidth = we.Data1
        FramebufferHeight = we.Data2
        SyncExtent(false)
        if contentUnderTitlebar { RefreshMetrics() }
        RaiseMetrics()
      }
      case SDLEventType.WindowDisplayChanged or SDLEventType.WindowDisplayScaleChanged {
        RefreshDisplayPacing(true)
        pixelDensityChange = true
        RefreshMetrics()
        RaiseMetrics()
        DisplayChanged?.Invoke()
      }
      case SDLEventType.WindowShown {
        RefreshDisplayPacing(true)
        VisibilityChanged?.Invoke()
      }
      case SDLEventType.WindowHidden { VisibilityChanged?.Invoke() }
      case SDLEventType.WindowMinimized or SDLEventType.WindowMaximized or SDLEventType.WindowRestored
        or SDLEventType.WindowEnterFullscreen or SDLEventType.WindowLeaveFullscreen {
        let state = NativePlacementState(SDL.GetWindowFlags(window))
        if state != WindowState.Minimized { placementRestoredState = state }
        if PlatOs.Win { SyncWindowsState(t, state) }
        if t == SDLEventType.WindowRestored || t == SDLEventType.WindowEnterFullscreen
          || t == SDLEventType.WindowLeaveFullscreen {
          RefreshDisplayPacing(true)
          if contentUnderTitlebar {
            RefreshMetrics()
            RaiseMetrics()
          }
        }
        if t == SDLEventType.WindowMinimized || t == SDLEventType.WindowRestored {
          VisibilityChanged?.Invoke()
        }
        if t == SDLEventType.WindowRestored { SyncRestoredFocus() }
        StateChanged?.Invoke(state)
      }
      case SDLEventType.WindowFocusGained { RaiseFocusChanged(true) }
      case SDLEventType.WindowFocusLost {
        pointerButtons = PointerButtons.None
        SDL.SDL_CaptureMouse(0)
        RaiseFocusChanged(false)
      }
      case SDLEventType.WindowMouseEnter {
        var x = 0.0F
        var y = 0.0F
        pointerButtons = MapPointerButtons(SDL.SDL_GetMouseState(&x, &y))
        PointerMoved?.Invoke(MousePointerId, PointerDevice.Mouse, x, y, pointerButtons,
          MousePressure(pointerButtons), MapModifiers(SdlRuntime.EventModifierMask))
      }
      case SDLEventType.WindowCloseRequested { RequestClose() }
      case SDLEventType.WindowOccluded {
        if occlusionSupported { OcclusionChanged?.Invoke(WindowOcclusion.Occluded) }
      }
      case SDLEventType.WindowExposed {
        if we.Data1 == 1 { return }
        let skip = liveExposedHandled && we.Timestamp == liveExposedTimestamp
        liveExposedHandled = false
        if !skip { RaiseExposed(false) }
      }
      case SDLEventType.WindowSafeAreaChanged { RefreshSafeArea() }
      default { }
    }
  }

  private func SyncWindowsState(t SDLEventType, state WindowState) {
    let hwnd = WindowsHandle()
    if t == SDLEventType.WindowEnterFullscreen {
      WindowsBackdrop.SetFullscreen(hwnd, true, windowDecorated)
      WindowsBackdrop.EnsureFullscreenBounds(hwnd)
    } else if t == SDLEventType.WindowLeaveFullscreen
      || ((t == SDLEventType.WindowMaximized || t == SDLEventType.WindowRestored)
        && state != WindowState.Fullscreen) {
      if t == SDLEventType.WindowLeaveFullscreen || WindowsBackdrop.IsFullscreen(hwnd) {
        WindowsBackdrop.SetFullscreen(hwnd, false, windowDecorated)
      }
      WindowsBackdrop.SetMaximizedCorner(hwnd, state == WindowState.Maximized, windowDecorated)
    }
  }

  private func MapModifiers(v uint16) KeyModifiers -> KeyModifiers.FromFlags(
    (v & uint16(0x0300)) != 0, (v & uint16(0x0003)) != 0,
    (v & uint16(0x00C0)) != 0, (v & uint16(0x0C00)) != 0)
  private func MapPointerButton(b uint8) PointerButton -> switch b {
    case SDL.SDL_BUTTON_LEFT: PointerButton.Primary
    case SDL.SDL_BUTTON_RIGHT: PointerButton.Secondary
    case SDL.SDL_BUTTON_MIDDLE: PointerButton.Middle
    case SDL.SDL_BUTTON_X1: PointerButton.Back
    case SDL.SDL_BUTTON_X2: PointerButton.Forward
    default: PointerButton.None
  }
  private func MapPointerButtons(s uint32) PointerButtons ->
    PointerButtons(int32((s & 0x19u) | ((s & 2u) << 1) | ((s & 4u) >> 1)))
  private func NativePointerMask(b uint8) uint32 -> 1u << int32(uint32(b) - 1u)
  private func PenButtons(s uint32) PointerButtons -> PointerButtons(int32(s & 0x1Fu))
  private func MousePressure(b PointerButtons) float32 -> (int32(b) & 1) != 0 ? 1.0F : 0.0F
  private func NormP(p float32) float32 -> Single.IsNaN(p) || p <= 0.0F ? 0.0F : (p >= 1.0F ? 1.0F : p)
  private func PenPressure(id int64) float32 ->
    penPressures != nil && penPressures!!.TryGetValue(id, out var p) ? p : 0.0F

  private func GetTouchPointerId(key TouchContactKey) int64 {
    if touchPointers.TryGetValue(key, out var pid) { return pid }
    if nextTouchPointerId == -1L { throw InvalidOperationException("SDL touch pointer ID space exhausted.") }
    pid = nextTouchPointerId
    nextTouchPointerId++
    touchPointers.Add(key, pid)
    return pid
  }

  private func ConvertCompositionRange(text string, start int32, len int32) (int32, int32) {
    if start < 0 || len < 0 { return (0, 0) }
    var s = 0
    var cur = 0
    var u0 = -1
    var u1 = -1
    while true {
      if s == start { u0 = cur }
      if s == start + len { u1 = cur }
      if cur >= text.Length { break }
      cur += Char.IsSurrogatePair(text, cur) ? 2 : 1
      s++
    }
    return u0 >= 0 && u1 >= 0 ? (u0, u1 - u0) : (0, 0)
  }

  private func MapKey(key SDLScancode) Key {
    let c = int32(key)
    if c >= 4 && c <= 29 { return Key(int32(Key.A) + c - 4) }
    if c >= 30 && c <= 38 { return Key(int32(Key.Number1) + c - 30) }
    if c >= 40 && c <= 57 { return keys40[c - 40] }
    if c >= 58 && c <= 69 { return Key(int32(Key.F1) + c - 58) }
    if c >= 70 && c <= 78 { return keys70[c - 70] }
    if c >= 79 && c <= 82 { return Key(int32(Key.Right) + c - 79) }
    if c >= 84 && c <= 88 { return Key(int32(Key.KeypadDivide) + c - 84) }
    if c >= 89 && c <= 97 { return Key(int32(Key.Keypad1) + c - 89) }
    if c >= 104 && c <= 115 { return Key(int32(Key.F13) + c - 104) }
    if c >= 224 && c <= 231 { return keysMod[c - 224] }
    return switch c {
      case 39: Key.Number0
      case 83: Key.NumLock
      case 98: Key.Keypad0
      case 99: Key.KeypadDecimal
      case 101 or 118: Key.Menu
      case 103: Key.KeypadEqual
      case 135: Key.World1
      case 136: Key.World2
      case 262: Key.MediaPlay
      case 263: Key.MediaPause
      case 265: Key.MediaFastForward
      case 266: Key.MediaRewind
      case 267: Key.MediaNext
      case 268: Key.MediaPrevious
      case 269: Key.MediaStop
      case 271: Key.MediaPlayPause
      case 280: Key.BrowserSearch
      case 282: Key.BrowserBack
      case 283: Key.BrowserForward
      case 285: Key.BrowserRefresh
      default: Key.Unknown
    }
  }
}
