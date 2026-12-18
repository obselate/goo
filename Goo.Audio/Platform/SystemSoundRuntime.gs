package Goo.Audio

import System
import System.Runtime.InteropServices

internal unsafe shared class SystemSoundRuntime {
  private let gate object = Object()
  private var linuxCtx nint

  internal func Play(sound SystemSound) bool {
    try {
      if OperatingSystem.IsWindows() {
        let alias = sound == SystemSound.Click ? "MenuCommand" : "SystemExclamation"
        return PlayWindows(alias, nint(0), 0x10003u) != 0
      }
      if OperatingSystem.IsMacOS() {
        if sound == SystemSound.Click { return false }
        BeepMac()
        return true
      }
      return OperatingSystem.IsLinux() && !OperatingSystem.IsAndroid() && playLinux(sound)
    } catch (e Exception) when e is DllNotFoundException || e is EntryPointNotFoundException { return false }
  }

  private func playLinux(sound SystemSound) bool {
    lock gate {
      if linuxCtx == nint(0) {
        if CreateLinux(&linuxCtx) < 0 { return false }
        AppDomain.CurrentDomain.ProcessExit += shutdown
      }
      var props nint
      if CreateProplistLinux(&props) < 0 { return false }
      let id = sound == SystemSound.Click ? "button-pressed" : "dialog-warning"
      try {
        return SetProplistLinux(props, "event.id", id) == 0
          && PlayFullLinux(linuxCtx, 0u, props, nint(0), nint(0)) == 0
      } finally { let _ = DestroyProplistLinux(props) }
    }
  }

  private func shutdown(sender object?, args EventArgs) {
    lock gate {
      if linuxCtx == nint(0) { return }
      DestroyLinux(linuxCtx)
      linuxCtx = nint(0)
    }
  }

  @DllImport("winmm.dll", EntryPoint: "PlaySoundW", CharSet: CharSet.Unicode)
  private func PlayWindows(name string, module nint, flags uint32) int32;
  @DllImport("/System/Library/Frameworks/AppKit.framework/AppKit", EntryPoint: "NSBeep")
  private func BeepMac();
  @DllImport("libcanberra.so.0", EntryPoint: "ca_context_create")
  private func CreateLinux(context *nint) int32;
  @DllImport("libcanberra.so.0", EntryPoint: "ca_proplist_create")
  private func CreateProplistLinux(proplist *nint) int32;
  @DllImport("libcanberra.so.0", EntryPoint: "ca_proplist_sets")
  private func SetProplistLinux(proplist nint, key string, value string) int32;
  @DllImport("libcanberra.so.0", EntryPoint: "ca_proplist_destroy")
  private func DestroyProplistLinux(proplist nint) int32;
  @DllImport("libcanberra.so.0", EntryPoint: "ca_context_play_full")
  private func PlayFullLinux(context nint, id uint32, proplist nint, callback nint, userData nint) int32;
  @DllImport("libcanberra.so.0", EntryPoint: "ca_context_destroy")
  private func DestroyLinux(context nint) int32;
}
