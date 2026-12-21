package Goo.Android

import Android.Content
import Android.Media
import Android.OS
import Goo
import System

internal sealed class AndroidAudioFocus : IDisposable {
    private let context Context
    private let audioManager AudioManager?
    private let handler Handler
    private let focusListener FocusChangeListener
    private let noisyReceiver NoisyAudioReceiver
    private let gate object = Object()
    private var focusRequest AudioFocusRequestClass?
    private var hasFocus bool
    private var noisyRegistered bool
    private var active bool
    private var disposed bool

    internal init(context Context, handler Handler) {
        this.context = context.ApplicationContext ?? context
        this.handler = handler
        audioManager = this.context.GetSystemService(Context.AudioService) as AudioManager
        focusListener = FocusChangeListener(this)
        noisyReceiver = NoisyAudioReceiver(this)
        AndroidAudioPolicyBridge.RegisterHost(OnPlaybackActiveChanged)
    }

    internal func OnPause() {
        lock gate {
            if disposed { return }
            AbandonLocked()
        }
    }

    internal func OnResume() {
        var shouldAcquire = false
        lock gate {
            if disposed { return }
            shouldAcquire = active || AndroidAudioPolicyBridge.IsPlaybackActive
        }
        if shouldAcquire { EnsureFocus() }
    }

    private func OnPlaybackActiveChanged(isPlaying bool) {
        handler.Post(() -> {
            if disposed { return }
            if isPlaying { EnsureFocus() }
            else {
                lock gate {
                    active = false
                    AbandonLocked()
                }
            }
        })
    }

    private func EnsureFocus() {
        lock gate {
            if disposed { return }
            active = true
            if hasFocus { return }
            guard let mgr = audioManager else { return }
            using let attrs = AudioAttributes.Builder()
                .SetUsage(AudioUsageKind.Media)!!
                .SetContentType(AudioContentType.Music)!!
                .Build()!!
            let req = AudioFocusRequestClass.Builder(AudioFocus.Gain)
                .SetAudioAttributes(attrs)
                .SetOnAudioFocusChangeListener(focusListener, handler)
                .Build()!!
            let res = mgr.RequestAudioFocus(req)
            if res == AudioFocusRequest.Granted {
                focusRequest = req
                hasFocus = true
                AndroidAudioPolicyBridge.SetPolicy(false, 1.0F)
                RegisterNoisyLocked()
            } else {
                req.Dispose()
                AndroidAudioPolicyBridge.SetPolicy(true, 1.0F)
            }
        }
    }

    private func RegisterNoisyLocked() {
        if noisyRegistered { return }
        using let filter = IntentFilter(AudioManager.ActionAudioBecomingNoisy)
        context.RegisterReceiver(noisyReceiver, filter, ReceiverFlags.NotExported)
        noisyRegistered = true
    }

    private func UnregisterNoisyLocked() {
        if !noisyRegistered { return }
        noisyRegistered = false
        try { context.UnregisterReceiver(noisyReceiver) } catch (_ Exception) { }
    }

    private func AbandonLocked() {
        UnregisterNoisyLocked()
        if hasFocus {
            if let mgr = audioManager, let req = focusRequest {
                mgr.AbandonAudioFocusRequest(req)
            }
            hasFocus = false
        }
        focusRequest?.Dispose()
        focusRequest = nil
        AndroidAudioPolicyBridge.SetPolicy(false, 1.0F)
    }

    private func HandleFocusChange(focusChange AudioFocus) {
        if disposed { return }
        switch focusChange {
            case AudioFocus.Gain {
                AndroidAudioPolicyBridge.SetPolicy(false, 1.0F)
            }
            case AudioFocus.LossTransientCanDuck {
                AndroidAudioPolicyBridge.SetPolicy(false, 0.2F)
            }
            case AudioFocus.LossTransient {
                AndroidAudioPolicyBridge.SetPolicy(true, 1.0F)
            }
            case AudioFocus.Loss {
                lock gate {
                    active = false
                    AbandonLocked()
                }
                AndroidAudioPolicyBridge.RequestInterrupt()
            }
            default { }
        }
    }

    private func HandleBecomingNoisy() {
        if disposed { return }
        lock gate {
            active = false
            AbandonLocked()
        }
        AndroidAudioPolicyBridge.RequestInterrupt()
    }

    public func Dispose() {
        lock gate {
            if disposed { return }
            disposed = true
            active = false
            AbandonLocked()
        }
        AndroidAudioPolicyBridge.RegisterHost(nil)
        focusListener.Dispose()
        noisyReceiver.Dispose()
    }

    private class FocusChangeListener(owner AndroidAudioFocus) : Java.Lang.Object, AudioManager.IOnAudioFocusChangeListener {
        func OnAudioFocusChange(focusChange AudioFocus) -> owner.HandleFocusChange(focusChange)
    }

    private class NoisyAudioReceiver(owner AndroidAudioFocus) : BroadcastReceiver {
        override func OnReceive(context Context?, intent Intent?) {
            if intent?.Action == AudioManager.ActionAudioBecomingNoisy {
                owner.HandleBecomingNoisy()
            }
        }
    }
}
