package Goo.Audio

import System
import System.Runtime.InteropServices
import System.Threading

internal class AndroidSoundVoice : SoundVoiceBase {
  internal let Gate object = Object()
  internal var Stream nint
  internal var EndFrame int64 = -1
  internal let Worker Thread
  private let samples ([]float32)?
  private var pos int32

  internal init(channels int32, samples([]float32)?, read Func[[]float32, int32, int32]?, gain float32,
    bytes int32) : base(bytes, gain, channels, read, true) {
    this.samples = samples
    Worker = Thread(() -> pull())
    Worker.IsBackground = true
  }

  private func finish(status SoundPlaybackStatus, stop bool = false) bool {
    if stop { AndroidSoundRuntime.StopStream(Stream) }
    Progress = status
    return false
  }

  private func pull() {
    let pin = GCHandle.Alloc(Buffer, GCHandleType.Pinned)
    var (rem, off) = (0, 0)
    try { while step(pin, ref rem, ref off) { Thread.Sleep(1) } }
    catch (_ Exception) { lock Gate { Progress = SoundPlaybackStatus.SourceFailure } }
    finally { pin.Free() }
  }

  private func step(pin GCHandle, ref rem int32, ref off int32) bool {
    lock Gate {
      if Stream == nint(0) { return false }
      if Progress != SoundPlaybackStatus.Playing { return true }
      if AndroidSoundRuntime.StreamState(Stream) == 13 { return finish(SoundPlaybackStatus.NativeFailure) }
      if EndFrame >= 0 && AndroidSoundRuntime.FramesRead(Stream) >= EndFrame {
        return finish(SoundPlaybackStatus.Completed, true)
      }
      if rem == 0 {
        if EndFrame >= 0 {
          Array.Clear(Buffer)
          rem = SoundBackend.StreamFrames
        } else if let pcm = samples {
          rem = Math.Min(SoundBackend.StreamFrames, (pcm.Length - pos) / Channels)
          Array.Copy(pcm, pos, Buffer, 0, rem * Channels)
          pos += rem * Channels
          ClampBuffer(rem, Level)
        } else { rem = ReadStream(SoundBackend.StreamFrames, Level) }
        off = 0
        if rem == 0 && EndFrame < 0 {
          EndFrame = AndroidSoundRuntime.FramesWritten(Stream)
          if AndroidSoundRuntime.FramesRead(Stream) >= EndFrame {
            return finish(SoundPlaybackStatus.Completed, true)
          }
        }
      }
      if rem > 0 {
        let ptr = pin.AddrOfPinnedObject() + nint(off * Channels * 4)
        let n = AndroidSoundRuntime.WriteStream(Stream, ptr, rem, 1000000L)
        if n < 0 { return finish(SoundPlaybackStatus.NativeFailure) }
        rem -= n
        off += n
      }
      return true
    }
  }
}

internal unsafe class AndroidSoundRuntime : SoundBackend {
  shared {
    private let sharedGate object = Object()
    private var sharedRuntime AndroidSoundRuntime?

    internal func Open() SoundPlayer? {
      lock sharedGate {
        if let cur = sharedRuntime {
          cur.references++
          return SoundPlayer(cur)
        }
        try {
          var (b, s) = (nint(0), nint(0))
          if CreateBuilder(&b) != 0 { return nil }
          try {
            if OpenStream(b, &s) != 0 { return nil }
            CloseStream(s)
          } finally { DeleteBuilder(b) }
          let rt = AndroidSoundRuntime()
          sharedRuntime = rt
          return SoundPlayer(rt)
        } catch (e Exception) when e is DllNotFoundException || e is EntryPointNotFoundException { return nil }
      }
    }

    @DllImport("libaaudio.so", EntryPoint: "AAudio_createStreamBuilder")
    private func CreateBuilder(builder *nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_delete")
    private func DeleteBuilder(builder nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setSampleRate")
    private func SetSampleRate(builder nint, rate int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setChannelCount")
    private func SetChannels(builder nint, channels int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setFormat")
    private func SetFormat(builder nint, format int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_write")
    internal func WriteStream(stream nint, buffer nint, frames int32, timeoutNanoseconds int64) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_openStream")
    private func OpenStream(builder nint, stream *nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_close")
    private func CloseStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_requestStart")
    private func StartStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_requestPause")
    private func PauseStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_requestStop")
    internal func StopStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_getState")
    internal func StreamState(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_getFramesWritten")
    internal func FramesWritten(stream nint) int64;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_getFramesRead")
    internal func FramesRead(stream nint) int64;
  }

  protected override func CreateVoice(sampleRate int32, channels int32, samples([]float32)?,
    read Func[[]float32, int32, int32]?, gain float32, bytes int32) SoundVoiceBase? {
    var b nint
    if CreateBuilder(&b) != 0 { return nil }
    let state = AndroidSoundVoice(channels, samples, read, gain, bytes)
    try {
      SetSampleRate(b, sampleRate)
      SetChannels(b, channels)
      SetFormat(b, 2)
      var s nint
      if OpenStream(b, &s) != 0 { return nil }
      state.Stream = s
      if StartStream(s) != 0 {
        CloseStream(s)
        return nil
      }
      return state
    } finally { DeleteBuilder(b) }
  }

  protected override func StartVoice(state SoundVoiceBase) -> AndroidSoundVoice(state).Worker.Start()

  protected override func PollStatus(state SoundVoiceBase) SoundPlaybackStatus {
    let v = AndroidSoundVoice(state)
    lock v.Gate {
      if v.Stream == nint(0) { return v.Progress }
      if StreamState(v.Stream) == 13 { return SoundPlaybackStatus.NativeFailure }
      if v.Progress == SoundPlaybackStatus.Playing && v.EndFrame >= 0
        && FramesRead(v.Stream) >= v.EndFrame { return SoundPlaybackStatus.Completed }
      return v.Progress
    }
  }

  internal override func Gain(playback SoundPlayback) float32 {
    let s = AndroidSoundVoice(playback.State)
    lock s.Gate { return s.Level }
  }

  internal override func SetGain(playback SoundPlayback, gain float32) {
    SoundPlayer.ValidateGain(gain)
    let s = AndroidSoundVoice(playback.State)
    lock s.Gate { if s.Stream != nint(0) { s.Level = gain } }
  }

  internal override func Pause(playback SoundPlayback, paused bool) {
    lock gate {
      let s = AndroidSoundVoice(playback.State)
      var failed = false
      lock s.Gate {
        if s.Stream == nint(0) { return }
        if paused && s.Progress == SoundPlaybackStatus.Playing {
          failed = PauseStream(s.Stream) != 0
          s.Progress = SoundPlaybackStatus.Paused
        } else if !paused && s.Progress == SoundPlaybackStatus.Paused {
          failed = StartStream(s.Stream) != 0
          s.Progress = SoundPlaybackStatus.Playing
        }
      }
      if failed { StopVoice(playback, SoundPlaybackStatus.NativeFailure) }
    }
  }

  internal override func Release(owner SoundPlayer) {
    lock sharedGate { ReleaseOwner(owner, () -> { sharedRuntime = nil }) }
  }

  protected override func DetachVoice(state SoundVoiceBase, progress SoundPlaybackStatus) bool {
    let v = AndroidSoundVoice(state)
    var s nint
    lock v.Gate {
      s = v.Stream
      if s == nint(0) { return false }
      v.Stream = nint(0)
      v.Progress = progress
    }
    v.Worker.Join()
    CloseStream(s)
    return true
  }
}
