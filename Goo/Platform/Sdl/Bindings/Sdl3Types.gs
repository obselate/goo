package Goo

import System
import System.Runtime.InteropServices

@Flags
internal enum SDLInitFlags {
  Audio = 0x10;
  Video = 0x20;
  Events = 0x4000;
}

@Flags
internal enum SDLWindowFlags {
  Fullscreen = 0x1;
  Occluded = 0x4;
  Hidden = 0x8;
  Borderless = 0x10;
  Resizable = 0x20;
  Minimized = 0x40;
  Maximized = 0x80;
  HighPixelDensity = 0x2000;
  Tooltip = 0x40000;
  PopupMenu = 0x80000;
  Vulkan = 0x10000000;
  Transparent = 0x40000000;
}

internal enum SDLHitTestResult {
  Normal = 0;
  Draggable = 1;
  ResizeTopleft = 2;
  ResizeTop = 3;
  ResizeTopright = 4;
  ResizeRight = 5;
  ResizeBottomright = 6;
  ResizeBottom = 7;
  ResizeBottomleft = 8;
  ResizeLeft = 9;
}

internal enum SDLSystemCursor {
  Default = 0;
  Text = 1;
  Wait = 2;
  Crosshair = 3;
  Progress = 4;
  NwseResize = 5;
  NeswResize = 6;
  EwResize = 7;
  NsResize = 8;
  Move = 9;
  NotAllowed = 10;
  Pointer = 11;
  NwResize = 12;
  NResize = 13;
  NeResize = 14;
  EResize = 15;
  SeResize = 16;
  SResize = 17;
  SwResize = 18;
  WResize = 19;
}

internal enum SDLSystemTheme {
  Unknown = 0;
  Light = 1;
  Dark = 2;
}

internal enum SDLHintPriority {
  Default = 0;
  Normal = 1;
  Override = 2;
}

@Flags
internal enum SDLMessageBoxFlags {
  Error = 0x10;
  Warning = 0x20;
  Information = 0x40;
}

internal enum SDLPixelFormat {
  Unknown = 0;
  Rgba8888 = 0x16462004;
  Abgr8888 = 0x16762004;
}

internal enum SDLScancode {
  Unknown = 0;
  A = 4;
  B = 5;
  C = 6;
  D = 7;
  E = 8;
  F = 9;
  G = 10;
  H = 11;
  I = 12;
  J = 13;
  K = 14;
  L = 15;
  M = 16;
  N = 17;
  O = 18;
  P = 19;
  Q = 20;
  R = 21;
  S = 22;
  T = 23;
  U = 24;
  V = 25;
  W = 26;
  X = 27;
  Y = 28;
  Z = 29;
  Scancode1 = 30;
  Scancode2 = 31;
  Scancode3 = 32;
  Scancode4 = 33;
  Scancode5 = 34;
  Scancode6 = 35;
  Scancode7 = 36;
  Scancode8 = 37;
  Scancode9 = 38;
  Scancode0 = 39;
  Return = 40;
  Escape = 41;
  Backspace = 42;
  Tab = 43;
  Space = 44;
  Minus = 45;
  Equals = 46;
  Leftbracket = 47;
  Rightbracket = 48;
  Backslash = 49;
  Semicolon = 51;
  Apostrophe = 52;
  Grave = 53;
  Comma = 54;
  Period = 55;
  Slash = 56;
  Capslock = 57;
  F1 = 58;
  F2 = 59;
  F3 = 60;
  F4 = 61;
  F5 = 62;
  F6 = 63;
  F7 = 64;
  F8 = 65;
  F9 = 66;
  F10 = 67;
  F11 = 68;
  F12 = 69;
  Printscreen = 70;
  Scrolllock = 71;
  Pause = 72;
  Insert = 73;
  Home = 74;
  Pageup = 75;
  Delete = 76;
  End = 77;
  Pagedown = 78;
  Right = 79;
  Left = 80;
  Down = 81;
  Up = 82;
  Numlockclear = 83;
  KpDivide = 84;
  KpMultiply = 85;
  KpMinus = 86;
  KpPlus = 87;
  KpEnter = 88;
  Kp1 = 89;
  Kp2 = 90;
  Kp3 = 91;
  Kp4 = 92;
  Kp5 = 93;
  Kp6 = 94;
  Kp7 = 95;
  Kp8 = 96;
  Kp9 = 97;
  Kp0 = 98;
  KpPeriod = 99;
  Application = 101;
  KpEquals = 103;
  F13 = 104;
  F14 = 105;
  F15 = 106;
  F16 = 107;
  F17 = 108;
  F18 = 109;
  F19 = 110;
  F20 = 111;
  F21 = 112;
  F22 = 113;
  F23 = 114;
  F24 = 115;
  Menu = 118;
  International1 = 135;
  International2 = 136;
  Lctrl = 224;
  Lshift = 225;
  Lalt = 226;
  Lgui = 227;
  Rctrl = 228;
  Rshift = 229;
  Ralt = 230;
  Rgui = 231;
}

internal enum SDLAudioFormat {
  Unknown = 0;
  F32Le = 0x8120;
  F32Be = 0x9120;
}

internal enum SDLEventAction {
  Addevent = 0;
  Peekevent = 1;
  Getevent = 2;
}

internal enum SDLPenAxis {
  Pressure = 0;
  Xtilt = 1;
  Ytilt = 2;
  Distance = 3;
  Rotation = 4;
  Slider = 5;
  TangentialPressure = 6;
}

@Flags
internal enum SDLPenInputFlags {
  Down = 0x1;
  Button1 = 0x2;
  Button2 = 0x4;
  Button3 = 0x8;
  Button4 = 0x10;
  Button5 = 0x20;
}

internal enum SDLMouseWheelDirection {
  Normal = 0;
  Flipped = 1;
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLRect {
  internal var X int32
  internal var Y int32
  internal var W int32
  internal var H int32

  internal init(x int32, y int32, w int32, h int32) {
    X = x
    Y = y
    W = w
    H = h
  }
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLAudioSpec {
  internal var Format SDLAudioFormat
  internal var Channels int32
  internal var Freq int32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLSurface {
  internal var Flags uint32
  internal var Format SDLPixelFormat
  internal var W int32
  internal var H int32
  internal var Pitch int32
  internal var Pixels *void
  internal var Refcount int32
  internal var Reserved *void
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLDisplayMode {
  internal var DisplayID uint32
  internal var Format SDLPixelFormat
  internal var W int32
  internal var H int32
  internal var PixelDensity float32
  internal var RefreshRate float32
  internal var RefreshRateNumerator int32
  internal var RefreshRateDenominator int32
  internal var Internal *void
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLLocale {
  internal var Language *uint8
  internal var Country *uint8
}

@StructLayout(LayoutKind.Sequential)
internal struct SDLWindowPtr : IEquatable[SDLWindowPtr] {
  internal let Handle nint

  internal init(handle nint) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nint(0)
  }

  shared {
    internal prop Null SDLWindowPtr {
      get -> SDLWindowPtr(nint(0))
    }
  }

  public func Equals(other SDLWindowPtr) bool -> Handle == other.Handle
  public override func Equals(other object?) bool -> other is SDLWindowPtr && Equals(other)
  public override func GetHashCode() int32 -> Handle.GetHashCode()
}

internal func (left SDLWindowPtr) operator == (right SDLWindowPtr) bool -> left.Handle == right.Handle
internal func (left SDLWindowPtr) operator != (right SDLWindowPtr) bool -> left.Handle != right.Handle

@StructLayout(LayoutKind.Sequential)
internal struct SDLCursorPtr : IEquatable[SDLCursorPtr] {
  internal let Handle nint

  internal init(handle nint) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nint(0)
  }

  shared {
    internal prop Null SDLCursorPtr {
      get -> SDLCursorPtr(nint(0))
    }
  }

  public func Equals(other SDLCursorPtr) bool -> Handle == other.Handle
  public override func Equals(other object?) bool -> other is SDLCursorPtr && Equals(other)
  public override func GetHashCode() int32 -> Handle.GetHashCode()
}

internal func (left SDLCursorPtr) operator == (right SDLCursorPtr) bool -> left.Handle == right.Handle
internal func (left SDLCursorPtr) operator != (right SDLCursorPtr) bool -> left.Handle != right.Handle

@StructLayout(LayoutKind.Sequential)
internal struct SDLAudioStreamPtr : IEquatable[SDLAudioStreamPtr] {
  internal let Handle nint

  internal init(handle nint) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nint(0)
  }

  shared {
    internal prop Null SDLAudioStreamPtr {
      get -> SDLAudioStreamPtr(nint(0))
    }
  }

  public func Equals(other SDLAudioStreamPtr) bool -> Handle == other.Handle
  public override func Equals(other object?) bool -> other is SDLAudioStreamPtr && Equals(other)
  public override func GetHashCode() int32 -> Handle.GetHashCode()
}

internal func (left SDLAudioStreamPtr) operator == (right SDLAudioStreamPtr) bool -> left.Handle == right.Handle
internal func (left SDLAudioStreamPtr) operator != (right SDLAudioStreamPtr) bool -> left.Handle != right.Handle

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLAudioSpecPtr {
  internal let Handle *SDLAudioSpec

  internal init(handle *SDLAudioSpec) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nil
  }

  shared {
    internal prop Null SDLAudioSpecPtr {
      get -> SDLAudioSpecPtr(nil)
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLSurfacePtr {
  internal let Handle *SDLSurface

  internal init(handle *SDLSurface) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nil
  }

  internal prop Pixels *void {
    get -> Handle -> Pixels
  }

  internal prop Pitch int32 {
    get -> Handle -> Pitch
  }

  internal prop W int32 {
    get -> Handle -> W
  }

  internal prop H int32 {
    get -> Handle -> H
  }

  shared {
    internal prop Null SDLSurfacePtr {
      get -> SDLSurfacePtr(nil)
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLDisplayModePtr {
  internal let Handle *SDLDisplayMode

  internal init(handle *SDLDisplayMode) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nil
  }

  internal prop W int32 {
    get -> Handle -> W
  }

  internal prop H int32 {
    get -> Handle -> H
  }

  internal prop PixelDensity float32 {
    get -> Handle -> PixelDensity
  }

  internal prop RefreshRate float32 {
    get -> Handle -> RefreshRate
  }

  internal prop RefreshRateNumerator int32 {
    get -> Handle -> RefreshRateNumerator
  }

  internal prop RefreshRateDenominator int32 {
    get -> Handle -> RefreshRateDenominator
  }

  shared {
    internal prop Null SDLDisplayModePtr {
      get -> SDLDisplayModePtr(nil)
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLLocalePtr {
  internal let Handle *SDLLocale

  internal init(handle *SDLLocale) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nil
  }

  internal prop this[index int32] SDLLocale {
    get -> Handle[index]
  }

  shared {
    internal prop Null SDLLocalePtr {
      get -> SDLLocalePtr(nil)
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLLocalePtrPtr {
  internal let Handle **SDLLocale

  internal init(handle **SDLLocale) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nil
  }

  internal prop this[index int32] SDLLocalePtr {
    get -> SDLLocalePtr(Handle[index])
  }

  shared {
    internal prop Null SDLLocalePtrPtr {
      get -> SDLLocalePtrPtr(nil)
    }
  }
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SDLEventPtr {
  internal let Handle *SDLEvent

  internal init(handle *SDLEvent) {
    Handle = handle
  }

  internal prop IsNull bool {
    get -> Handle == nil
  }

  shared {
    internal prop Null SDLEventPtr {
      get -> SDLEventPtr(nil)
    }
  }
}
