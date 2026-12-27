package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices

/// Identifies the pointer button that changed for an input event.
public enum PointerButton { None = 0; Primary = 1; Secondary = 2; Middle = 3; Back = 4; Forward = 5 }

/// Identifies the pointer buttons held during an input event.
@Flags
public enum PointerButtons { None = 0; Primary = 1; Secondary = 2; Middle = 4; Back = 8; Forward = 16 }

/// Identifies the pointer device type that produced a pointer event.
public enum PointerDevice { Mouse = 0; Touch = 1; Pen = 2 }

internal func pointerButtonMask(b PointerButton) PointerButtons ->
  b >= PointerButton.Primary && b <= PointerButton.Forward
    ? PointerButtons(1 << (int32(b) - 1)) : PointerButtons.None
internal func addPointerButton(bs PointerButtons, b PointerButton) PointerButtons ->
  PointerButtons(int32(bs) | int32(pointerButtonMask(b)))
internal func removePointerButton(bs PointerButtons, b PointerButton) PointerButtons ->
  PointerButtons(int32(bs) & ~int32(pointerButtonMask(b)))

internal func inputSubTry(prev Exception?, action () -> void) Exception? {
  try { action() } catch (e Exception) { return prev ?? e }
  return prev
}
internal func inputSubThrow(err Exception?) { if let e = err { ExceptionDispatchInfo.Capture(e).Throw() } }
internal func inputSubPt(x float32, y float32) Point -> Point{ X: float64(x), Y: float64(y) }
internal func inputSubLocal(n Node, x float32, y float32) Point ->
  Point{ X: float64(x - n.Rect.X), Y: float64(y - n.Rect.Y) }
internal func inputSubLocalPt(n Node, x float32, y float32, out pos Point) bool {
  let pt = TransformGeometry.WindowToNode(n, x, y)
  pos = pt.Valid ? inputSubLocal(n, pt.X, pt.Y) : Point{}
  return pt.Valid
}
internal func inputSubDistSq(dx float64, dy float64) float64 -> dx * dx + dy * dy
internal func inputSubSpan(a int32, b int32) TextRange -> TextRange(Math.Min(a, b), Math.Abs(b - a))
internal func inputSubIsTextKind(n Node) bool -> n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor
internal func inputSubIsScrollable(n Node) bool ->
  n.Kind != NodeKind.Editor && (n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll
    || Virtualization.State(n) != nil)
internal func inputSubStopBoundary(n Node) bool -> n.IsPortal || n.FocusScopeBoundary
internal func inputSubNodeCenter(n Node) TransformPoint ->
  TransformGeometry.NodeToWindow(n, n.Rect.X + n.Rect.W * 0.5F, n.Rect.Y + n.Rect.H * 0.5F)

internal func inputSubInTree(root Node, target Node?, checkRetired bool, checkHidden bool) bool {
  var cur = target
  while let n = cur {
    if (checkRetired && n.Retired) || (checkHidden && n.PaintInputHidden) { return false }
    if n == root { return true }
    cur = n.Parent
  }
  return false
}

private class InputSubDispatchFrame {
  internal var Generation int64
  internal var Stopped bool
  internal var Prevented bool
  internal var Current NodeMount
  internal var CapOwner NodeMount
  internal var CapTarget NodeMount
  internal var RelTarget NodeMount
  internal func ClearMounts() {
    Current = NodeMount{}
    CapOwner = NodeMount{}
    CapTarget = NodeMount{}
    RelTarget = NodeMount{}
  }
}

internal class InputDispatchControl {
  private var frames Stack[InputSubDispatchFrame]?
  private var cur InputSubDispatchFrame = InputSubDispatchFrame()
  internal var Active bool
  internal prop Generation int64 { get -> cur.Generation }
  internal prop PropagationStopped bool { get -> cur.Stopped }
  internal prop DefaultPrevented bool { get -> cur.Prevented }
  internal prop CurrentTarget Node? { get -> cur.Current.Current }
  internal prop CaptureOwner Node? { get -> cur.CapOwner.Current }
  internal prop CaptureTarget Node? { get -> cur.CapTarget.Current }
  internal prop ReleaseTarget Node? { get -> cur.RelTarget.Current }

  internal func Begin(gen int64, captureOwner Node? = nil) {
    if Active {
      (frames ??= Stack[InputSubDispatchFrame]()).Push(cur)
      cur = InputSubDispatchFrame()
    }
    cur.Generation = gen
    cur.Stopped = false
    cur.Prevented = false
    cur.ClearMounts()
    cur.CapOwner = NodeMount(captureOwner)
    Active = true
  }

  internal func Finish(gen int64) {
    if !Active || cur.Generation != gen { return }
    if let stack = frames && stack.Count > 0 { cur = stack.Pop() }
    else {
      Active = false
      cur.ClearMounts()
    }
  }

  private func frameFor(gen int64, operation string) InputSubDispatchFrame {
    if Active && cur.Generation == gen { return cur }
    if let stack = frames { for f in stack { if f.Generation == gen { return f } } }
    throw InvalidOperationException("$operation came after the event ended: call it before the first await of the handler.")
  }

  internal func Stop(gen int64, operation string) { frameFor(gen, operation).Stopped = true }
  internal func Prevent(gen int64, operation string) { frameFor(gen, operation).Prevented = true }
  internal func SetCurrentTarget(gen int64, target Node?) {
    if Active && cur.Generation == gen { cur.Current = NodeMount(target) }
  }
  internal func Capture(gen int64) {
    let f = frameFor(gen, "PointerEvent.Capture")
    if let t = f.Current.Current { f.CapTarget = NodeMount(t) }
  }
  internal func ReleaseCapture(gen int64) {
    let f = frameFor(gen, "PointerEvent.ReleaseCapture")
    if let t = f.Current.Current && f.CapOwner.Current == t {
      f.RelTarget = NodeMount(t)
    }
  }
}

/// Describes a pointer input callback.
public struct PointerEvent {
  /// Gets the stable identifier for this pointer while it is connected.
  public prop PointerId int64 { get -> Identity?.Id ?? 0 }
  /// Gets the pointer device type that produced this event.
  public prop Device PointerDevice { get -> Identity?.Device ?? PointerDevice.Mouse }
  /// Reports whether this contact is primary for its active device-type sequence.
  public prop IsPrimary bool { get; internal init; }
  /// Gets normalized pressure in the inclusive range from 0 to 1.
  public prop Pressure float64 { get; internal init; }
  /// Gets the pointer position in the current handler coordinates.
  public prop Position Point { get; internal init; }
  /// Gets the pointer position in logical window coordinates.
  public prop WindowPosition Point { get; internal init; }
  /// Gets movement since the preceding pointer position in the current handler coordinates.
  public prop Delta Point { get; internal init; }
  /// Gets the pointer button that changed, or None for movement.
  public prop Button PointerButton { get; internal init; }
  /// Gets the normalized press count (1 to 3) on down and matching up; zero on other events.
  /// Counts use the same target, button, 400 ms, and 4 logical pixel policy as text selection.
  public prop ClickCount int32 { get; internal init; }
  /// True when a clickable, focusable or disabled descendant is below this handler on the routed path.
  /// Applies to down, move, up, and cancel; hover notifications are not routed.
  public prop IsFromInteractiveChild bool { get; internal init; }
  /// Gets the pointer buttons held after the event transition.
  public prop Buttons PointerButtons { get; internal init; }
  /// Gets the modifier keys held for the event.
  public prop Modifiers KeyModifiers { get; internal init; }
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64 { get; init; }
  internal prop Identity PointerContact? { get; init; }

  /// Stops further callback propagation for this event.
  public func StopPropagation() { Control?.Stop(Generation, "PointerEvent.StopPropagation") }
  /// Prevents the default behavior for this event.
  public func PreventDefault() { Control?.Prevent(Generation, "PointerEvent.PreventDefault") }
  /// Requests pointer capture for the current callback target.
  public func Capture() { Control?.Capture(Generation) }
  /// Releases pointer capture held by the current callback target.
  public func ReleaseCapture() { Control?.ReleaseCapture(Generation) }
}

/// Describes a primary-pointer drag in element-local and window coordinates.
public struct PointerDragEvent {
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64 { get; init; }
  internal prop Identity PointerContact? { get; init; }
  internal prop HitInput PointerInput? { get; init; }
  internal prop HitRoot NodeMount { get; init; }
  internal prop HitTarget NodeMount { get; init; }

  /// Reports whether normal hit testing at the sample position includes this element.
  /// Evaluated when read. Canceled events report false.
  public prop IsOverTarget bool {
    get -> Phase != GesturePhase.Canceled
      && HitInput?.PointerDragHits(HitRoot.Current, HitTarget.Current, WindowPosition) == true
  }
  /// Gets the drag transition.
  public prop Phase GesturePhase { get; internal init; }
  /// Gets why the drag was canceled, or None for other transitions.
  public prop Reason GestureCancelReason { get; internal init; }
  /// Gets the current sample position relative to the receiving element.
  public prop Position Point { get; internal init; }
  /// Gets the position in logical window units.
  public prop WindowPosition Point { get; internal init; }
  /// Gets the displacement from the press position in element-local units.
  public prop Translation Point { get; internal init; }
  /// Gets movement from the previous sample in element-local units.
  public prop Delta Point { get; internal init; }
  /// Gets the keyboard modifiers at this sample.
  public prop Modifiers KeyModifiers { get; internal init; }
  /// Gets the pointer device.
  public prop Device PointerDevice { get -> Identity?.Device ?? PointerDevice.Mouse }
  /// Gets the stable pointer identifier.
  public prop PointerId int64 { get -> Identity?.Id ?? 0L }

  /// Stops further routing of this input sample.
  public func StopPropagation() { Control?.Stop(Generation, "PointerDragEvent.StopPropagation") }
  /// Prevents the default behavior for this input sample.
  public func PreventDefault() { Control?.Prevent(Generation, "PointerDragEvent.PreventDefault") }
}

/// Describes a pointer wheel callback.
public struct WheelEvent {
  /// Gets the wheel position in the current handler coordinates.
  public prop Position Point { get; internal init; }
  /// Gets the wheel position in logical window coordinates.
  public prop WindowPosition Point { get; internal init; }
  /// Gets the raw platform wheel movement.
  public prop Delta Point { get; internal init; }
  /// Gets the modifier keys held for the event.
  public prop Modifiers KeyModifiers { get; internal init; }
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64 { get; init; }

  /// Stops further callback propagation for this event.
  public func StopPropagation() { Control?.Stop(Generation, "WheelEvent.StopPropagation") }
  /// Prevents the default behavior for this event.
  public func PreventDefault() { Control?.Prevent(Generation, "WheelEvent.PreventDefault") }
}

@DllImport("user32.dll", EntryPoint: "SystemParametersInfoW")
private func systemWheelSetting(action uint32, parameter uint32, out value uint32, flags uint32) int32;

internal shared class InputPolicy {
  internal var Mac bool = OperatingSystem.IsMacOS()

  internal func WheelUnit(vertical bool, viewport float32,
    precision WheelPrecision = WheelPrecision.PlatformDefault) float32 {
    if precision == WheelPrecision.Precise || (Mac && precision == WheelPrecision.PlatformDefault) {
      return 10.0F
    }
    var count uint32 = 3
    if OperatingSystem.IsWindows()
      && systemWheelSetting(vertical ? uint32(0x0068) : uint32(0x006C), 0, out count, 0) == 0 { count = 3 }
    return count == UInt32.MaxValue ? viewport
      : MathF.Min(float32(count) * (vertical ? 32.0F : 16.0F), viewport)
  }
}

internal shared class InputMetadata {
  internal func HasState(blob Blob) bool ->
    InputCallbacks.HasBlobCallbacks(blob) || TextInputCallbacks.HasBlobCallbacks(blob)
      || DragDropMetadata.HasBlobBindings(blob) || GestureMetadata.Get(blob) != nil

  internal func Refresh(n Node) {
    n.HasSparseInputState = InputCallbacks.HasNodeCallbacks(n) || TextInputCallbacks.HasNodeCallbacks(n)
      || DragDropMetadata.HasNodeBindings(n) || GestureMetadata.Get(n) != nil
  }

  internal func Sync(n Node, b Blob) bool {
    let ch = InputCallbacks.Sync(n, b) | TextInputCallbacks.Sync(n, b)
      | DragDropMetadata.Sync(n, b) | GestureMetadata.Sync(n, b)
    Refresh(n)
    return ch
  }
}

internal data struct QueuedInputEvent {
  internal var IsPointer bool
  internal var IsFocusLost bool
  internal var IsFocusGained bool
  internal var NativeTimestamp uint64
  internal var Pointer QueuedPointerEvent
  internal var PointerFrame ([]QueuedPointerEvent)?
  internal var PointerFrameCount int32
  internal var Keyboard KeyboardEvent
}

internal class InputEventQueue(owner Window? = nil) {
  private let events Queue[QueuedInputEvent] = Queue[QueuedInputEvent]()
  private var draining bool
  internal prop IsDispatching bool { get -> draining }
  internal prop HasPending bool { get -> events.Count > 0 }

  private func nowSeconds() float64 -> float64(Stopwatch.GetTimestamp()) / float64(Stopwatch.Frequency)

  internal func Add(value QueuedPointerEvent) {
    if owner?.NativeInputSuppressed == true { return }
    var rec = value
    if rec.ReceivedTime == 0.0 { rec.ReceivedTime = nowSeconds() }
    events.Enqueue(QueuedInputEvent{
      IsPointer: true, Pointer: rec, NativeTimestamp: PopupInputContext.Timestamp })
    if rec.Kind == PointerEventKind.Press { owner?.NotifyInputActivity(WindowInputKind.PointerDown) }
    else if rec.Kind == PointerEventKind.Wheel { owner?.NotifyInputActivity(WindowInputKind.Wheel) }
  }

  internal func AddPointerFrame(samples ReadOnlySpan[QueuedPointerEvent], scale float32) {
    if owner?.NativeInputSuppressed == true || samples.Length == 0 { return }
    let buf = ArrayPool[QueuedPointerEvent].Shared.Rent(samples.Length)
    let time = nowSeconds()
    var queued = false
    try {
      for i in 0 ... samples.Length {
        var s = samples[i]
        s.Kind = PointerEventKind.Move
        s.X /= scale
        s.Y /= scale
        s.ReceivedTime = time
        buf[i] = s
      }
      events.Enqueue(QueuedInputEvent{ IsPointer: true, PointerFrame: buf,
        PointerFrameCount: samples.Length, NativeTimestamp: PopupInputContext.Timestamp })
      queued = true
    } finally { if !queued { ArrayPool[QueuedPointerEvent].Shared.Return(buf) } }
  }

  internal func Add(value KeyboardEvent) {
    if owner?.NativeInputSuppressed == true { return }
    events.Enqueue(QueuedInputEvent{ Keyboard: value, NativeTimestamp: PopupInputContext.Timestamp })
    if value.Kind == KeyboardEventKind.Press { owner?.NotifyInputActivity(WindowInputKind.KeyDown) }
  }

  internal func AddFocusLost() -> events.Enqueue(QueuedInputEvent{ IsFocusLost: true })
  internal func AddFocusGained() -> events.Enqueue(QueuedInputEvent{ IsFocusGained: true })
  internal func Finish() -> draining = false
  internal func Begin() bool {
    if draining { return false }
    draining = true
    return true
  }

  internal func Take(out value QueuedInputEvent) bool {
    if !events.TryDequeue(out value) { return false }
    if value.IsFocusLost { owner?.SetInputModifiers(KeyModifiers.None) }
    else if value.IsPointer && value.PointerFrame == nil {
      if value.Pointer.Kind <= PointerEventKind.Release || value.Pointer.Kind == PointerEventKind.Wheel {
        owner?.SetInputModifiers(value.Pointer.Modifiers)
      }
    } else if !value.IsPointer && !value.IsFocusGained && value.Keyboard.Kind <= KeyboardEventKind.Release {
      owner?.SetInputModifiers(value.Keyboard.Modifiers)
    }
    return true
  }

  internal func Clear() {
    while events.TryDequeue(out var v) {
      if let f = v.PointerFrame { ArrayPool[QueuedPointerEvent].Shared.Return(f) }
    }
  }
}
