package Goo

import System
import System.Threading

internal shared class AndroidAudioPolicyBridge {
    private let gate object = Object()
    private var duckGain float32 = 1.0F
    private var suspended int32
    private var playbackActive int32
    private var playbackChanged Action[bool]?
    private var wakeMixer Action?
    private var interruptPlayback Action?

    internal prop DuckGain float32 {
        get -> Volatile.Read(in duckGain)
    }

    internal prop IsSuspended bool {
        get -> Volatile.Read(in suspended) != 0
    }

    internal prop IsPlaybackActive bool {
        get -> Volatile.Read(in playbackActive) != 0
    }

    internal func RegisterHost(onPlaybackActiveChanged Action[bool]?) {
        var active = false
        lock gate {
            playbackChanged = onPlaybackActiveChanged
            active = Volatile.Read(in playbackActive) != 0
        }
        if active { onPlaybackActiveChanged?.Invoke(true) }
    }

    internal func RegisterRuntime(onWake Action?, onInterrupt Action?) {
        lock gate {
            wakeMixer = onWake
            interruptPlayback = onInterrupt
        }
    }

    internal func ReportPlaybackActive(active bool) {
        let next = active ? 1 : 0
        if Interlocked.Exchange(ref playbackActive, next) == next { return }
        var cb Action[bool]?
        lock gate { cb = playbackChanged }
        cb?.Invoke(active)
    }

    internal func SetPolicy(isSuspended bool, gain float32) {
        Volatile.Write(ref duckGain, Math.Clamp(gain, 0.0F, 1.0F))
        Volatile.Write(ref suspended, isSuspended ? 1 : 0)
        var cb Action?
        lock gate { cb = wakeMixer }
        cb?.Invoke()
    }

    internal func RequestInterrupt() {
        Volatile.Write(ref duckGain, 1.0F)
        Volatile.Write(ref suspended, 0)
        var cb Action?
        lock gate { cb = interruptPlayback }
        cb?.Invoke()
    }
}
