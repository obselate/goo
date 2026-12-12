package Goo

import System
import System.Runtime.InteropServices

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate PortalPreferenceSignal(connection nint, sender nint, path nint, contract nint,
  signal nint, parameters nint, data nint);

internal unsafe partial class SdlHost {
  private var preferenceContext nint
  private var preferenceBus nint
  private var preferenceSubscription uint32
  private var preferenceOwnerSubscription uint32
  private var preferenceSignal PortalPreferenceSignal?
  private var preferencePortalUnavailable bool
  private var linuxPreferencesLoaded bool
  private var portalDirty bool = true
  private var portalTheme SystemTheme?
  private var portalSounds bool?
  private var portalAccent Color?
  private var portalContrast bool?

  private func ReadLinuxPreferences(theme SystemTheme) PlatformPreferences {
    try {
      if !preferencePortalUnavailable {
        if preferenceContext == nint(0) {
          preferenceContext = g_main_context_new()
          g_main_context_push_thread_default(preferenceContext)
          try {
            preferenceBus = g_bus_get_sync(2, nint(0), nint(0))
            if preferenceBus != nint(0) {
              g_dbus_connection_set_exit_on_close(preferenceBus, 0)
              let callback PortalPreferenceSignal = (connection, sender, path, contract, signal, parameters, data) -> {
                portalDirty = true
                nextPreferencesTicks = 0
                SdlRuntime.Wake()
              }
              preferenceSignal = callback
              preferenceSubscription = g_dbus_connection_signal_subscribe(preferenceBus,
                "org.freedesktop.portal.Desktop", "org.freedesktop.portal.Settings", "SettingChanged",
                "/org/freedesktop/portal/desktop", nint(0), 0, callback, nint(0), nint(0))
              preferenceOwnerSubscription = g_dbus_connection_signal_subscribe(preferenceBus,
                "org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged",
                "/org/freedesktop/DBus", "org.freedesktop.portal.Desktop", 0, callback, nint(0), nint(0))
            }
          } finally { g_main_context_pop_thread_default(preferenceContext) }
        }
        if preferenceBus != nint(0) && portalDirty {
          var nextTheme SystemTheme?
          var nextSounds bool?
          var nextAccent Color?
          var nextContrast bool?
          let all = ReadPortalPreferencesAll()
          if all != nint(0) {
            try {
              let appearance = g_variant_lookup_value(all, "org.freedesktop.appearance", "a{sv}")
              if appearance != nint(0) {
                try {
                  let colorScheme = LookupPortalValue(appearance, "color-scheme")
                  if colorScheme != nint(0) {
                    try {
                      if g_variant_is_of_type(colorScheme, "u") != 0 {
                        let level = g_variant_get_uint32(colorScheme)
                        if level == 1u { nextTheme = SystemTheme.Dark }
                        else if level == 2u { nextTheme = SystemTheme.Light }
                      }
                    } finally { g_variant_unref(colorScheme) }
                  }
                  nextAccent = ReadPortalAccentColor(appearance)
                  let contrast = LookupPortalValue(appearance, "contrast")
                  if contrast != nint(0) {
                    try {
                      if g_variant_is_of_type(contrast, "u") != 0 {
                        let level = g_variant_get_uint32(contrast)
                        if level <= 2u { nextContrast = level == 1u }
                      }
                    } finally { g_variant_unref(contrast) }
                  }
                } finally { g_variant_unref(appearance) }
              }
              let sound = g_variant_lookup_value(all, "org.gnome.desktop.sound", "a{sv}")
              if sound != nint(0) {
                try {
                  nextSounds = ReadPortalEventSounds(sound)
                } finally { g_variant_unref(sound) }
              }
            } finally { g_variant_unref(all) }
          }
          portalTheme = nextTheme
          portalSounds = nextSounds
          portalAccent = nextAccent
          portalContrast = nextContrast
          portalDirty = false
        } else if preferenceBus == nint(0) {
          portalDirty = false
        }
      }
    } catch (_ DllNotFoundException) {
      preferencePortalUnavailable = true
      portalDirty = false
    } catch (_ EntryPointNotFoundException) {
      preferencePortalUnavailable = true
      portalDirty = false
    }
    linuxPreferencesLoaded = true
    return PlatformPreferences{Theme: portalTheme ?? theme, EventSoundsEnabled: portalSounds, AccentColor: portalAccent, HighContrast: portalContrast}
  }

  private func ReadPortalPreferencesAll() nint {
    let parameters = g_variant_parse(nint(0), "([\"org.freedesktop.appearance\", \"org.gnome.desktop.sound\"],)",
      nint(0), nint(0), nint(0))
    if parameters == nint(0) { return nint(0) }
    var reply nint
    try {
      // G_DBUS_CALL_FLAGS_NO_AUTO_START = 1
      reply = g_dbus_connection_call_sync(preferenceBus, "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop", "org.freedesktop.portal.Settings", "ReadAll", parameters,
        "(a{sa{sv}})", 1, 25, nint(0), nint(0))
    } finally {
      g_variant_unref(parameters)
    }
    if reply == nint(0) { return nint(0) }
    try {
      return g_variant_get_child_value(reply, nuint(0))
    } finally {
      g_variant_unref(reply)
    }
  }

  private func LookupPortalValue(dictionary nint, key string) nint {
    var value = g_variant_lookup_value(dictionary, key, nint(0))
    if value == nint(0) { return nint(0) }
    while g_variant_is_of_type(value, "v") != 0 {
      let child = g_variant_get_variant(value)
      g_variant_unref(value)
      value = child
    }
    return value
  }

  private func ReadPortalEventSounds(sound nint) bool? {
    let value = LookupPortalValue(sound, "event-sounds")
    if value == nint(0) { return nil }
    try {
      if g_variant_is_of_type(value, "b") != 0 { return g_variant_get_boolean(value) != 0 }
      return nil
    } finally { g_variant_unref(value) }
  }

  private func ReadPortalAccentColor(appearance nint) Color? {
    let value = LookupPortalValue(appearance, "accent-color")
    if value == nint(0) { return nil }
    try {
      if g_variant_is_of_type(value, "(ddd)") == 0 { return nil }
      var red float64
      var green float64
      var blue float64
      g_variant_get(value, "(ddd)", out red, out green, out blue)
      if !Double.IsFinite(red) || !Double.IsFinite(green) || !Double.IsFinite(blue)
        || red < 0.0 || red > 1.0 || green < 0.0 || green > 1.0 || blue < 0.0 || blue > 1.0 { return nil }
      return Color.FromNormalized(float32(red), float32(green), float32(blue), 1.0F)
    } finally { g_variant_unref(value) }
  }

  private func PollPreferenceSignals() {
    if preferenceContext == nint(0) { return }
    while g_main_context_iteration(preferenceContext, 0) != 0 { }
  }

  private func ReleasePreferencePortal() {
    if preferenceBus != nint(0) {
      g_dbus_connection_signal_unsubscribe(preferenceBus, preferenceSubscription)
      g_dbus_connection_signal_unsubscribe(preferenceBus, preferenceOwnerSubscription)
      g_object_unref(preferenceBus)
      preferenceBus = nint(0)
    }
    if preferenceContext != nint(0) {
      g_main_context_unref(preferenceContext)
      preferenceContext = nint(0)
    }
    preferenceSignal = nil
  }

  shared {
    @DllImport("libgio-2.0.so.0")
    private func g_bus_get_sync(kind int32, cancellable nint, error nint) nint;
    @DllImport("libgio-2.0.so.0")
    private func g_dbus_connection_set_exit_on_close(connection nint, enabled int32);
    @DllImport("libgio-2.0.so.0")
    private func g_dbus_connection_call_sync(connection nint, bus string, path string, contract string,
      method string, parameters nint, replyType string, flags int32, timeout int32, cancellable nint, error nint) nint;
    @DllImport("libgio-2.0.so.0")
    private func g_dbus_connection_signal_subscribe(connection nint, sender string, contract string, member string,
      path string, argument nint, flags int32, callback PortalPreferenceSignal, data nint, destroy nint) uint32;
    @DllImport("libgio-2.0.so.0")
    private func g_dbus_connection_signal_subscribe(connection nint, sender string, contract string, member string,
      path string, argument string, flags int32, callback PortalPreferenceSignal, data nint, destroy nint) uint32;
    @DllImport("libgio-2.0.so.0")
    private func g_dbus_connection_signal_unsubscribe(connection nint, subscription uint32);
    @DllImport("libgobject-2.0.so.0")
    private func g_object_unref(value nint);
    @DllImport("libglib-2.0.so.0")
    private func g_main_context_new() nint;
    @DllImport("libglib-2.0.so.0")
    private func g_main_context_push_thread_default(context nint);
    @DllImport("libglib-2.0.so.0")
    private func g_main_context_pop_thread_default(context nint);
    @DllImport("libglib-2.0.so.0")
    private func g_main_context_iteration(context nint, mayBlock int32) int32;
    @DllImport("libglib-2.0.so.0")
    private func g_main_context_unref(context nint);
    @DllImport("libglib-2.0.so.0")
    private func g_variant_parse(variantType nint, text string, limit nint, endptr nint, error nint) nint;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_lookup_value(dictionary nint, key string, expectedType string) nint;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_lookup_value(dictionary nint, key string, expectedType nint) nint;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_get_child_value(value nint, index nuint) nint;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_get_variant(value nint) nint;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_is_of_type(value nint, signature string) int32;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_get_boolean(value nint) int32;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_get_uint32(value nint) uint32;
    @DllImport("libglib-2.0.so.0")
    private func g_variant_get(value nint, format string, out red float64, out green float64, out blue float64);
    @DllImport("libglib-2.0.so.0")
    private func g_variant_unref(value nint);
  }
}
