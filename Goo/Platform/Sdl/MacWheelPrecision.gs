package Goo

import System
import System.Runtime.InteropServices

internal enum WheelPrecision {
  PlatformDefault = 0;
  Precise = 1;
  Discrete = 2;
}

internal class MacWheelPrecision {
  shared {
    private const NSEventTypeScrollWheel int64 = 22L

    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_getClass")
    private func objc_getClass(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "sel_registerName")
    private func sel_registerName(name string) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
    private func sendPtr(receiver nint, selector nint) nint;
    @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend")
    private func sendBool(receiver nint, selector nint) uint8;

    private var initialized bool
    private var nsApplicationClass nint
    private var selSharedApplication nint
    private var selCurrentEvent nint
    private var selType nint
    private var selHasPreciseScrollingDeltas nint

    private func ensureSelectors() {
      if initialized { return }
      initialized = true
      nsApplicationClass = objc_getClass("NSApplication")
      selSharedApplication = sel_registerName("sharedApplication")
      selCurrentEvent = sel_registerName("currentEvent")
      selType = sel_registerName("type")
      selHasPreciseScrollingDeltas = sel_registerName("hasPreciseScrollingDeltas")
    }

    internal func DetectCurrentEvent() uint32 {
      if !OperatingSystem.IsMacOS() { return 0u }
      ensureSelectors()
      if nsApplicationClass == nint(0) || selSharedApplication == nint(0)
        || selCurrentEvent == nint(0) || selType == nint(0)
        || selHasPreciseScrollingDeltas == nint(0) {
        return 0u
      }
      let app = sendPtr(nsApplicationClass, selSharedApplication)
      if app == nint(0) { return 0u }
      let current = sendPtr(app, selCurrentEvent)
      if current == nint(0) { return 0u }
      if int64(sendPtr(current, selType)) != NSEventTypeScrollWheel { return 0u }
      return sendBool(current, selHasPreciseScrollingDeltas) != uint8(0)
        ? uint32(int32(WheelPrecision.Precise))
        : uint32(int32(WheelPrecision.Discrete))
    }

    internal func Decode(reserved uint32) WheelPrecision -> switch reserved {
      case 1u: WheelPrecision.Precise
      case 2u: WheelPrecision.Discrete
      default: WheelPrecision.PlatformDefault
    }
  }
}
