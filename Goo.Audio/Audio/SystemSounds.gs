package Goo.Audio

import System

/// Identifies a platform UI sound, not an application audio cue.
public enum SystemSound {
    Click,
    Alert
}

/// Plays optional UI feedback through platform sound APIs without opening a SoundPlayer.
public shared class SystemSounds {
    /// Requests a platform click or alert. Returning true confirms queueing, not audible output.
    /// Android and unavailable platform APIs return false. Invalid sound values throw.
    /// @param sound The system UI sound to request.
    /// @returns True when the platform accepted the request.
    public func TryPlay(sound SystemSound) bool {
        if sound != SystemSound.Click && sound != SystemSound.Alert {
            throw ArgumentOutOfRangeException("sound")
        }
        return SystemSoundRuntime.Play(sound)
    }
}
