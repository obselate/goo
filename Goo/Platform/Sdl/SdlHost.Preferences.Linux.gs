package Goo

import System
import System.Threading

internal unsafe partial class SdlHost {
  private const SettingsPortalDestination string = "org.freedesktop.portal.Desktop"
  private const SettingsPortalPath string = "/org/freedesktop/portal/desktop"
  private const SettingsPortalInterface string = "org.freedesktop.portal.Settings"
  private const SettingsPortalTimeoutMs int32 = 75

  private var preferenceBus DBusClient?
  private var preferenceSubscription IDisposable?
  private var preferenceOwnerSubscription IDisposable?
  private var preferencePortalUnavailable bool
  private var linuxPreferencesLoaded bool
  private var portalDirty int32 = 1
  private var portalTheme SystemTheme?
  private var portalSounds bool?
  private var portalAccent Color?
  private var portalContrast bool?

  private func ReadLinuxPreferences(theme SystemTheme) PlatformPreferences {
    if !preferencePortalUnavailable {
      if preferenceBus == nil {
        ConnectPreferencePortal()
      }
      if let bus = preferenceBus && bus.IsConnected && Interlocked.Exchange(ref portalDirty, 0) != 0 {
        ReadPortalPreferencesAll(bus)
      } else if preferenceBus == nil || !preferenceBus!!.IsConnected {
        Interlocked.Exchange(ref portalDirty, 0)
      }
    }
    linuxPreferencesLoaded = true
    return PlatformPreferences{
      Theme: portalTheme ?? theme,
      EventSoundsEnabled: portalSounds,
      AccentColor: portalAccent,
      HighContrast: portalContrast,
    }
  }

  private func ConnectPreferencePortal() {
    guard let address = DBusAddress.Session else {
      preferencePortalUnavailable = true
      Interlocked.Exchange(ref portalDirty, 0)
      return
    }
    let client = DBusClient(address, (_) -> {
      Interlocked.Exchange(ref portalDirty, 1)
      nextPreferencesTicks = 0
      SdlRuntime.Wake()
    })
    try {
      using let cts = CancellationTokenSource(SettingsPortalTimeoutMs)
      client.ConnectAsync(cts.Token).GetAwaiter().GetResult()
      let onSignal Action[DBusMessage] = (_) -> {
        Interlocked.Exchange(ref portalDirty, 1)
        nextPreferencesTicks = 0
        SdlRuntime.Wake()
      }
      preferenceSubscription = client.AddMatchAsync(DBusMatchRule{
        Sender: SettingsPortalDestination,
        Path: SettingsPortalPath,
        Interface: SettingsPortalInterface,
        Member: "SettingChanged",
      }, onSignal).GetAwaiter().GetResult()
      preferenceOwnerSubscription = client.AddMatchAsync(DBusMatchRule{
        Sender: "org.freedesktop.DBus",
        Path: "/org/freedesktop/DBus",
        Interface: "org.freedesktop.DBus",
        Member: "NameOwnerChanged",
        Arg0: SettingsPortalDestination,
      }, onSignal).GetAwaiter().GetResult()
      preferenceBus = client
    } catch (_ Exception) {
      ReleasePreferencePortal()
      client.Dispose()
      preferencePortalUnavailable = true
      Interlocked.Exchange(ref portalDirty, 0)
    }
  }

  private func ReadPortalPreferencesAll(bus DBusClient) {
    var nextTheme SystemTheme? = nil
    var nextSounds bool? = nil
    var nextAccent Color? = nil
    var nextContrast bool? = nil
    try {
      let writer = DBusWriter(96)
      writer.WriteStringArray([]string{"org.freedesktop.appearance", "org.gnome.desktop.sound"})
      using let cts = CancellationTokenSource(SettingsPortalTimeoutMs)
      let reply = bus.CallAsync(SettingsPortalDestination, SettingsPortalPath, SettingsPortalInterface,
        "ReadAll", "as", writer.ToArray(), DBusWire.FlagNoAutoStart, cts.Token).GetAwaiter().GetResult()
      if reply.Signature == "a{sa{sv}}" {
        let reader = reply.GetBodyReader()
        let outerEnd = reader.ReadArrayStart(8)
        while reader.HasNext(outerEnd) {
          reader.AlignStruct()
          let ns = reader.ReadString()
          let innerEnd = reader.ReadArrayStart(8)
          while reader.HasNext(innerEnd) {
            reader.AlignStruct()
            let key = reader.ReadString()
            if ns == "org.freedesktop.appearance" {
              if key == "color-scheme" {
                let sig = UnwrapVariantSignature(reader)
                if sig == "u" {
                  let level = reader.ReadUInt32()
                  if level == 1u { nextTheme = SystemTheme.Dark }
                  else if level == 2u { nextTheme = SystemTheme.Light }
                } else { reader.SkipValueBySignature(sig) }
              } else if key == "accent-color" {
                let sig = UnwrapVariantSignature(reader)
                if sig == "(ddd)" {
                  reader.AlignStruct()
                  let red = reader.ReadDouble()
                  let green = reader.ReadDouble()
                  let blue = reader.ReadDouble()
                  if Double.IsFinite(red) && Double.IsFinite(green) && Double.IsFinite(blue)
                    && red >= 0.0 && red <= 1.0 && green >= 0.0 && green <= 1.0 && blue >= 0.0 && blue <= 1.0 {
                    nextAccent = Color.FromNormalized(float32(red), float32(green), float32(blue), 1.0F)
                  }
                } else { reader.SkipValueBySignature(sig) }
              } else if key == "contrast" {
                let sig = UnwrapVariantSignature(reader)
                if sig == "u" {
                  let level = reader.ReadUInt32()
                  if level <= 2u { nextContrast = level == 1u }
                } else { reader.SkipValueBySignature(sig) }
              } else {
                reader.SkipVariant()
              }
            } else if ns == "org.gnome.desktop.sound" && key == "event-sounds" {
              let sig = UnwrapVariantSignature(reader)
              if sig == "b" {
                nextSounds = reader.ReadBool()
              } else { reader.SkipValueBySignature(sig) }
            } else {
              reader.SkipVariant()
            }
          }
        }
      }
    } catch (_ Exception) { }
    portalTheme = nextTheme
    portalSounds = nextSounds
    portalAccent = nextAccent
    portalContrast = nextContrast
  }

  private func UnwrapVariantSignature(reader DBusReader) string {
    var sig = reader.ReadSignature()
    var depth = 0
    while sig == "v" && depth < 8 {
      sig = reader.ReadSignature()
      depth++
    }
    return sig
  }

  private func ReleasePreferencePortal() {
    try { preferenceSubscription?.Dispose() } catch (_ Exception) { }
    preferenceSubscription = nil
    try { preferenceOwnerSubscription?.Dispose() } catch (_ Exception) { }
    preferenceOwnerSubscription = nil
    try { preferenceBus?.Dispose() } catch (_ Exception) { }
    preferenceBus = nil
  }
}
