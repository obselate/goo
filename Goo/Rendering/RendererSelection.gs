package Goo

import System

/// Holds the renderer preference and the renderer selected for this process.
internal class RendererSelection {
  private init() { }

  shared {
    private let gate object = Object()
    private var preference RendererPreference
    private var resolved bool
    private var software bool
    private var softwareReason string = ""

    internal prop Preference RendererPreference {
      get { lock gate { return preference } }
      set {
        lock gate {
          if resolved { throw InvalidOperationException("The renderer must be selected before the first window or offscreen session.") }
          preference = value
        }
      }
    }

    internal prop Software bool {
      get {
        Resolve()
        lock gate { return software }
      }
    }

    internal prop SoftwareReason string { get { lock gate { return softwareReason } } }

    internal func Resolve() RendererPreference {
      lock gate {
        if !resolved {
          resolved = true
          if preference == RendererPreference.Software { SelectSoftware("software renderer selected") }
        }
        return preference
      }
    }

    internal func SelectSoftware(reason string) {
      lock gate {
        software = true
        softwareReason = reason
      }
    }

    internal func ResetForTest() {
      lock gate {
        preference = RendererPreference.Automatic
        resolved = false
        software = false
        softwareReason = ""
      }
    }
  }
}
