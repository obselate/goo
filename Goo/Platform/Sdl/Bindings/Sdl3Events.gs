package Goo

import System.Runtime.InteropServices

internal enum SDLEventType {
  First = 0;
  Quit = 256;
  Terminating = 257;
  LocaleChanged = 263;
  SystemThemeChanged = 264;
  DisplayFirst = 337;
  DisplayOrientation = 337;
  DisplayAdded = 338;
  DisplayRemoved = 339;
  DisplayMoved = 340;
  DisplayDesktopModeChanged = 341;
  DisplayCurrentModeChanged = 342;
  DisplayContentScaleChanged = 343;
  DisplayUsableBoundsChanged = 344;
  DisplayLast = 344;
  WindowFirst = 514;
  WindowShown = 514;
  WindowHidden = 515;
  WindowExposed = 516;
  WindowMoved = 517;
  WindowResized = 518;
  WindowPixelSizeChanged = 519;
  WindowMetalViewResized = 520;
  WindowMinimized = 521;
  WindowMaximized = 522;
  WindowRestored = 523;
  WindowMouseEnter = 524;
  WindowMouseLeave = 525;
  WindowFocusGained = 526;
  WindowFocusLost = 527;
  WindowCloseRequested = 528;
  WindowHitTest = 529;
  WindowIccprofChanged = 530;
  WindowDisplayChanged = 531;
  WindowDisplayScaleChanged = 532;
  WindowSafeAreaChanged = 533;
  WindowOccluded = 534;
  WindowEnterFullscreen = 535;
  WindowLeaveFullscreen = 536;
  WindowDestroyed = 537;
  WindowHdrStateChanged = 538;
  WindowLast = 538;
  KeyDown = 768;
  KeyUp = 769;
  TextEditing = 770;
  TextInput = 771;
  KeymapChanged = 772;
  KeyboardAdded = 773;
  KeyboardRemoved = 774;
  TextEditingCandidates = 775;
  MouseMotion = 1024;
  MouseButtonDown = 1025;
  MouseButtonUp = 1026;
  MouseWheel = 1027;
  FingerDown = 1792;
  FingerUp = 1793;
  FingerMotion = 1794;
  FingerCanceled = 1795;
  PinchBegin = 1808;
  PinchUpdate = 1809;
  PinchEnd = 1810;
  ClipboardUpdate = 2304;
  DropFile = 4096;
  DropText = 4097;
  DropBegin = 4098;
  DropComplete = 4099;
  DropPosition = 4100;
  PenProximityIn = 4864;
  PenProximityOut = 4865;
  PenDown = 4866;
  PenUp = 4867;
  PenButtonDown = 4868;
  PenButtonUp = 4869;
  PenMotion = 4870;
  PenAxis = 4871;
  User = 32768;
  Last = 65535;
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLCommonEvent {
  internal var Type uint32
  internal var Reserved uint32
  internal var Timestamp uint64
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLDisplayEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var DisplayID uint32
  internal var Data1 int32
  internal var Data2 int32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLWindowEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Data1 int32
  internal var Data2 int32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLKeyboardEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var Scancode SDLScancode
  internal var Key int32
  internal var Mod uint16
  internal var Raw uint16
  internal var Down uint8
  internal var Repeat uint8
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLTextEditingEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Text *uint8
  internal var Start int32
  internal var Length int32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLTextEditingCandidatesEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Candidates **uint8
  internal var NumCandidates int32
  internal var SelectedCandidate int32
  internal var Horizontal uint8
  internal var Padding1 uint8
  internal var Padding2 uint8
  internal var Padding3 uint8
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLTextInputEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Text *uint8
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLMouseMotionEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var State uint32
  internal var X float32
  internal var Y float32
  internal var Xrel float32
  internal var Yrel float32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLMouseButtonEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var Button uint8
  internal var Down uint8
  internal var Clicks uint8
  internal var Padding uint8
  internal var X float32
  internal var Y float32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLMouseWheelEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var X float32
  internal var Y float32
  internal var Direction SDLMouseWheelDirection
  internal var MouseX float32
  internal var MouseY float32
  internal var IntegerX int32
  internal var IntegerY int32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLQuitEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLUserEvent {
  internal var Type uint32
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Code int32
  internal var Data1 *void
  internal var Data2 *void
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLTouchFingerEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var TouchID int64
  internal var FingerID int64
  internal var X float32
  internal var Y float32
  internal var Dx float32
  internal var Dy float32
  internal var Pressure float32
  internal var WindowID uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLPenProximityEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLPenMotionEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var PenState uint32
  internal var X float32
  internal var Y float32
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLPenTouchEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var PenState uint32
  internal var X float32
  internal var Y float32
  internal var Eraser uint8
  internal var Down uint8
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLPenButtonEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var PenState uint32
  internal var X float32
  internal var Y float32
  internal var Button uint8
  internal var Down uint8
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLPenAxisEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var Which uint32
  internal var PenState uint32
  internal var X float32
  internal var Y float32
  internal var Axis SDLPenAxis
  internal var Value float32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLDropEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var WindowID uint32
  internal var X float32
  internal var Y float32
  internal var Source *uint8
  internal var Data *uint8
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLClipboardEvent {
  internal var Type SDLEventType
  internal var Reserved uint32
  internal var Timestamp uint64
  internal var Owner uint8
  internal var NumMimeTypes int32
  internal var MimeTypes **uint8
}

@StructLayout(LayoutKind.Explicit, Size: 128)
internal unsafe struct SDLEvent {
  @FieldOffset(0) internal var Type uint32
  @FieldOffset(0) internal var Common SDLCommonEvent
  @FieldOffset(0) internal var Display SDLDisplayEvent
  @FieldOffset(0) internal var Window SDLWindowEvent
  @FieldOffset(0) internal var Key SDLKeyboardEvent
  @FieldOffset(0) internal var Edit SDLTextEditingEvent
  @FieldOffset(0) internal var EditCandidates SDLTextEditingCandidatesEvent
  @FieldOffset(0) internal var Text SDLTextInputEvent
  @FieldOffset(0) internal var Motion SDLMouseMotionEvent
  @FieldOffset(0) internal var Button SDLMouseButtonEvent
  @FieldOffset(0) internal var Wheel SDLMouseWheelEvent
  @FieldOffset(0) internal var Quit SDLQuitEvent
  @FieldOffset(0) internal var User SDLUserEvent
  @FieldOffset(0) internal var Tfinger SDLTouchFingerEvent
  @FieldOffset(0) internal var Pproximity SDLPenProximityEvent
  @FieldOffset(0) internal var Ptouch SDLPenTouchEvent
  @FieldOffset(0) internal var Pmotion SDLPenMotionEvent
  @FieldOffset(0) internal var Pbutton SDLPenButtonEvent
  @FieldOffset(0) internal var Paxis SDLPenAxisEvent
  @FieldOffset(0) internal var Drop SDLDropEvent
  @FieldOffset(0) internal var Clipboard SDLClipboardEvent
}
