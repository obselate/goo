package Goo.Audio

import System
import System.Collections.Generic

/// Describes output-device enumeration on the current platform.
public enum SoundDeviceStatus {
    Enumerated,
    Unsupported,
    SubsystemUnavailable,
    NativeFailure
}

/// Identifies one connected output within an undisposed device list.
public struct SoundOutputDevice : IEquatable[SoundOutputDevice] {
    internal let Owner SoundOutputDevices?
    internal let Id uint32
    private let name string?

    internal init(owner SoundOutputDevices, id uint32, name string) {
        Owner = owner
        Id = id
        this.name = name ?? ""
    }

    /// Gets the platform display name. Different outputs can have the same name.
    public prop Name string { get -> name ?? "" }

    /// Reports whether this device equals another.
    public func Equals(other SoundOutputDevice) bool ->
        Object.ReferenceEquals(Owner, other.Owner) && Id == other.Id && String.Equals(Name, other.Name, StringComparison.Ordinal)

    /// Reports whether this device equals another object.
    public override func Equals(obj object?) bool -> if obj is SoundOutputDevice other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(Owner, Id, Name)
}

/// Reports whether two sound output devices are equal.
public func (left SoundOutputDevice) operator == (right SoundOutputDevice) bool -> left.Equals(right)

/// Reports whether two sound output devices differ.
public func (left SoundOutputDevice) operator != (right SoundOutputDevice) bool -> !left.Equals(right)

/// Owns an output snapshot and its SDL subsystem reference. Dispose on the UI thread.
/// Open a chosen device before disposing this list. Open players keep their own device reference.
public class SoundOutputDevices : IDisposable {
    internal var Disposed bool
    internal let Initialized bool

    internal init(status SoundDeviceStatus, devices([]SoundOutputDevice)? = nil, initialized bool = false) {
        Status = status
        Devices = Array.AsReadOnly[SoundOutputDevice](devices ?? Array.Empty[SoundOutputDevice]())
        Initialized = initialized
    }

    /// Gets the enumeration outcome. Only Enumerated can carry devices.
    public prop Status SoundDeviceStatus { get; }

    /// Gets the output snapshot. Device entries cannot be retained for opening after this list is disposed.
    public prop Devices IReadOnlyList[SoundOutputDevice] { get; }

    /// Releases this snapshot's native subsystem reference. Existing players are not stopped.
    public func Dispose() -> SoundRuntime.ReleaseOutputs(this)
}
