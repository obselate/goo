package Goo.Audio

import System
import System.Collections.Generic

/// Describes playback progress, including terminal source and native failures.
public enum SoundPlaybackStatus { Playing, Paused, Completed, Stopped, SourceFailure, NativeFailure }

/// Owns cues and streams on a process-shared output device. Open and dispose on the UI thread.
/// Configure application metadata before opening audio. Other operations are thread-safe.
public class SoundPlayer : IDisposable {
  internal let Backend SoundBackend
  internal var Disposed bool

  internal init(backend SoundBackend) { Backend = backend }

  shared {
    internal const MaxVoices int32 = 16
    internal const MaxQueueBytes int32 = 33554432

    internal func ValidateGain(gain float32) {
      if !Single.IsFinite(gain) || gain < 0.0F || gain > 1.0F { throw ArgumentOutOfRangeException("gain") }
    }

    /// Opens an optional platform audio device, returning nil when unavailable or unsupported.
    /// @returns The opened sound player, or nil when unavailable.
    public func TryOpen() SoundPlayer? ->
      OperatingSystem.IsAndroid() ? AndroidSoundRuntime.Open() : SoundRuntime.Open()

    /// Enumerates desktop SDL outputs on the UI thread. Dispose the returned list after opening a choice.
    /// Unsupported or unavailable platforms return an empty list.
    /// @returns The disposable snapshot of connected output devices.
    public func EnumerateOutputDevices() SoundOutputDevices -> SoundRuntime.EnumerateOutputs()

    /// Opens an output from an undisposed enumeration on the UI thread.
    /// Returns nil if the device was unplugged or cannot open. Default or disposed-list arguments throw.
    /// @param output A device entry from EnumerateOutputDevices.
    /// @returns The opened sound player, or nil when unavailable.
    public func TryOpen(output SoundOutputDevice) SoundPlayer? {
      let owner = output.Owner
        ?? throw ArgumentException("Expected an output device from SoundPlayer.EnumerateOutputDevices.", "output")
      return SoundRuntime.Open(output.Id, owner)
    }
  }

  /// Queues an immutable cue with initial gain from zero through one.
  /// Each shared output budget is 16 voices and 32 MiB. Throws for invalid arguments or a disposed owner.
  /// @param source The immutable audio cue to play.
  /// @param gain Initial playback gain from 0 through 1.
  /// @returns The active playback handle, or nil when budgets are exceeded or native playback fails.
  public func TryPlay(source SoundSource, gain float32 = 1.0F) SoundPlayback? {
    ArgumentNullException.ThrowIfNull(source)
    return Backend.Play(this, source.SampleRate, source.Channels, source.Samples, nil, gain)
  }

  /// Pulls interleaved frames on the audio thread using a bounded 1024-frame buffer.
  /// Each playback has its own buffer. The consumer owns decoder state and synchronization.
  /// @param source The streaming audio source to play.
  /// @param gain Initial playback gain from 0 through 1.
  /// @returns The active playback handle, or nil when budgets are exceeded or native playback fails.
  public func TryPlay(source SoundStreamSource, gain float32 = 1.0F) SoundPlayback? {
    ArgumentNullException.ThrowIfNull(source)
    return Backend.Play(this, source.SampleRate, source.Channels, nil, source.Read, gain)
  }

  /// Stops only this owner's playback.
  public func StopAll() -> Backend.StopAll(this)

  /// Stops owned playback and releases the shared device on the UI thread. Repeated disposal is harmless.
  public func Dispose() -> Backend.Release(this)
}

/// Controls one playback. Device buffering can briefly outlast a stop or control change.
public class SoundPlayback : IDisposable {
  internal let Owner SoundPlayer
  internal let State SoundVoiceBase

  internal init(owner SoundPlayer, state SoundVoiceBase) {
    Owner = owner
    State = state
  }

  /// Gets progress and reclaims finished playback. Paused is not completion.
  public prop Status SoundPlaybackStatus { get -> Owner.Backend.Status(this) }

  /// Gets or sets live gain from zero through one. Non-finite or out-of-range gain throws.
  /// Setting gain after completion or stop has no effect.
  public prop Gain float32 {
    get -> Owner.Backend.Gain(this)
    set -> Owner.Backend.SetGain(this, value)
  }

  /// Pauses consumption without discarding queued frames. Safe after completion or stop.
  public func Pause() -> Owner.Backend.Pause(this, true)

  /// Resumes paused consumption. Safe after completion or stop.
  public func Resume() -> Owner.Backend.Pause(this, false)

  /// Stops playback and releases its stream. Safe after owner disposal.
  public func Stop() -> Owner.Backend.Stop(this)

  /// Stops playback and releases its stream.
  public func Dispose() -> Stop()
}

internal open class SoundVoiceBase(
  bytes int32, gain float32, channels int32, read Func[[]float32, int32, int32]?, allocBuf bool
) {
  internal let Bytes int32 = bytes
  internal let Channels int32 = channels
  internal let Read Func[[]float32, int32, int32]? = read
  internal let Buffer []float32 = allocBuf ? [SoundBackend.StreamFrames * channels]float32 : Array.Empty[float32]()
  internal var Level float32 = gain
  internal var Progress SoundPlaybackStatus = SoundPlaybackStatus.Playing

  internal func ReadStream(frames int32, scale float32) int32 {
    guard let reader = Read else { return 0 }
    let count = reader(Buffer, frames)
    if count < 0 || count > frames { throw ArgumentOutOfRangeException("frames") }
    ClampBuffer(count, scale)
    return count
  }

  internal func ClampBuffer(frames int32, scale float32) {
    for i in 0 ... frames * Channels { Buffer[i] = SoundSource.Clamp(Buffer[i]) * scale }
  }
}

internal abstract class SoundBackend {
  internal const StreamFrames int32 = 1024
  protected let gate object = Object()
  protected let voices List[SoundPlayback] = List[SoundPlayback]()
  protected var references int32 = 1
  protected var queuedBytes int32

  internal func Play(owner SoundPlayer, sampleRate int32, channels int32, samples([]float32)?,
    read Func[[]float32, int32, int32]?, gain float32) SoundPlayback? {
    SoundPlayer.ValidateGain(gain)
    lock gate {
      if owner.Disposed { throw ObjectDisposedException("SoundPlayer") }
      for var i = voices.Count - 1; i >= 0; i-- { Status(voices[i]) }
      let bytes = (samples?.Length ?? StreamFrames * channels) * 4
      if voices.Count >= SoundPlayer.MaxVoices || bytes > SoundPlayer.MaxQueueBytes - queuedBytes {
        return nil
      }
      guard let state = CreateVoice(sampleRate, channels, samples, read, gain, bytes) else { return nil }
      let playback = SoundPlayback(owner, state)
      voices.Add(playback)
      queuedBytes += bytes
      StartVoice(state)
      return playback
    }
  }

  internal func Status(playback SoundPlayback) SoundPlaybackStatus {
    lock gate {
      let p = PollStatus(playback.State)
      if p != SoundPlaybackStatus.Playing && p != SoundPlaybackStatus.Paused { StopVoice(playback, p) }
      return p
    }
  }

  internal func Stop(playback SoundPlayback) { lock gate { StopVoice(playback, SoundPlaybackStatus.Stopped) } }
  internal func StopAll(owner SoundPlayer) { lock gate { StopOwner(owner) } }

  protected func StopOwner(owner SoundPlayer) {
    for var i = voices.Count - 1; i >= 0; i-- {
      if Object.ReferenceEquals(voices[i].Owner, owner) { StopVoice(voices[i], SoundPlaybackStatus.Stopped) }
    }
  }

  protected func StopVoice(playback SoundPlayback, progress SoundPlaybackStatus) {
    if !DetachVoice(playback.State, progress) { return }
    queuedBytes -= playback.State.Bytes
    voices.Remove(playback)
  }

  protected func ReleaseOwner(owner SoundPlayer, onLast Action) {
    lock gate {
      if owner.Disposed { return }
      owner.Disposed = true
      StopOwner(owner)
      references--
      if references == 0 { onLast() }
    }
  }

  protected open func CreateVoice(sampleRate int32, channels int32, samples([]float32)?,
    read Func[[]float32, int32, int32]?, gain float32, bytes int32) SoundVoiceBase?;
  protected open func StartVoice(state SoundVoiceBase) { }
  protected open func PollStatus(state SoundVoiceBase) SoundPlaybackStatus;
  protected open func DetachVoice(state SoundVoiceBase, progress SoundPlaybackStatus) bool;
  internal open func Gain(playback SoundPlayback) float32;
  internal open func SetGain(playback SoundPlayback, gain float32);
  internal open func Pause(playback SoundPlayback, paused bool);
  internal open func Release(owner SoundPlayer);
}

/// Supplies mono or stereo frames for consumer decoders, synthesis, looping, seeking or channel mixing.
public class SoundStreamSource {
  internal let Read Func[[]float32, int32, int32]

  /// Retains a reader called on the audio thread with a reusable buffer and requested frame count.
  /// Return the frames written, zero for permanent end. Short reads continue on the next request.
  /// Write only the requested interleaved frames. Do not retain the buffer, block, call playback controls,
  /// or perform UI work. Exceptions, invalid counts and non-finite samples end playback with SourceFailure.
  /// Finite samples are clamped. Coordinate decoder changes outside the callback without blocking it.
  public init(sampleRate int32, channels int32, read Func[[]float32, int32, int32]) {
    SoundSource.ValidateFormat(sampleRate, channels)
    ArgumentNullException.ThrowIfNull(read)
    SampleRate = sampleRate
    Channels = channels
    Read = read
  }

  /// Gets frames per second, from 8000 through 192000.
  public prop SampleRate int32 { get; private set; }

  /// Gets the interleaved channel count, one or two.
  public prop Channels int32 { get; private set; }
}
