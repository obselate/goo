package Goo.Audio

import Goo
import System
import System.Collections.Generic
import System.Runtime.InteropServices

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate SoundPull(userData nint, stream nint, additional int32, total int32);

internal unsafe class SoundVoice : SoundVoiceBase {
  internal var Stream SDLAudioStreamPtr
  internal var Ended bool
  private var pin GCHandle
  private let callback SoundPull?

  internal init(stream SDLAudioStreamPtr, bytes int32, gain float32, channels int32,
    read Func[[]float32, int32, int32]?) : base(bytes, gain, channels, read, read != nil) {
    Stream = stream
    if read != nil {
      callback = pull
      pin = GCHandle.Alloc(Buffer, GCHandleType.Pinned)
    }
  }

  internal func Attach() bool -> if let cb = callback {
    SetCallback(nint(Stream.Handle), Marshal.GetFunctionPointerForDelegate(cb), nint(0)) != 0
  } else { false }

  internal func Destroy() {
    SDL.DestroyAudioStream(Stream)
    Stream = SDLAudioStreamPtr.Null
    if pin.IsAllocated { pin.Free() }
  }

  private func pull(userData nint, stream nint, additional int32, total int32) {
    if Ended || additional <= 0 { return }
    try {
      let count = ReadStream(Math.Min(SoundBackend.StreamFrames, (additional - 1) / (Channels * 4) + 1), 1.0F)
      if count == 0 {
        Ended = true
        if !SDL.FlushAudioStream(Stream) { Progress = SoundPlaybackStatus.NativeFailure }
        return
      }
      if !SDL.PutAudioStreamData(Stream, pin.AddrOfPinnedObject(), count * Channels * 4) {
        Progress = SoundPlaybackStatus.NativeFailure
        Ended = true
      }
    } catch (_ Exception) {
      Progress = SoundPlaybackStatus.SourceFailure
      Ended = true
    }
  }

  shared {
    @DllImport("SDL3", EntryPoint: "SDL_SetAudioStreamGetCallback", CallingConvention: CallingConvention.Cdecl)
    private func SetCallback(stream nint, callback nint, userData nint) uint8;
  }
}

internal unsafe class SoundRuntime(device uint32, requestedDevice uint32) : SoundBackend {
  shared {
    private const AudioFlag uint32 = uint32(SDLInitFlags.Audio)
    private let sharedGate object = Object()
    private let sharedRuntimes Dictionary[uint32, SoundRuntime] = Dictionary[uint32, SoundRuntime]()
    private var sdlResolverRegistered bool

    private func trySdl[T](caller string, fallback T, body Func[T]) T {
      if OperatingSystem.IsAndroid()
        || (!OperatingSystem.IsWindows() && !OperatingSystem.IsLinux() && !OperatingSystem.IsMacOS()) {
        return fallback
      }
      try {
        SdlRuntime.RequireMainThread(caller)
        lock sharedGate {
          if !sdlResolverRegistered {
            SdlRuntime.RegisterDllImportResolver(typeof(SoundVoice).Assembly)
            sdlResolverRegistered = true
          }
          return body()
        }
      } catch (e Exception) when e is DllNotFoundException || e is EntryPointNotFoundException
        || (e is TypeInitializationException
          && e.InnerException is DllNotFoundException or EntryPointNotFoundException) { return fallback }
    }

    internal func Open() SoundPlayer? -> Open(0xFFFFFFFFu, nil)

    internal func Open(requested uint32, outputs SoundOutputDevices?) SoundPlayer? ->
      trySdl[SoundPlayer?]("SoundPlayer.TryOpen", nil, () -> {
        if outputs?.Disposed == true { throw ObjectDisposedException("SoundOutputDevices") }
        if outputs != nil && String.IsNullOrEmpty(SDL.GetAudioDeviceNameS(requested)) { return nil }
        if sharedRuntimes.TryGetValue(requested, out var cur) {
          cur.references++
          return SoundPlayer(cur)
        }
        if !SDL.InitSubSystem(AudioFlag) { return nil }
        let dev = SDL.OpenAudioDevice(requested, SDLAudioSpecPtr.Null)
        if dev == 0u || !SDL.ResumeAudioDevice(dev) {
          if dev != 0u { SDL.CloseAudioDevice(dev) }
          SDL.QuitSubSystem(AudioFlag)
          return nil
        }
        let rt = SoundRuntime(dev, requested)
        sharedRuntimes.Add(requested, rt)
        return SoundPlayer(rt)
      })

    internal func EnumerateOutputs() SoundOutputDevices ->
      trySdl[SoundOutputDevices]("SoundPlayer.EnumerateOutputDevices", SoundOutputDevices(), () -> {
        if !SDL.InitSubSystem(AudioFlag) { return SoundOutputDevices() }
        var count int32
        let ids = SDL.GetAudioPlaybackDevices(&count)
        var ok = false
        try {
          if nint(ids) == nint(0) { return SoundOutputDevices() }
          let devices = [count]SoundOutputDevice
          let res = SoundOutputDevices(devices, true)
          for i in 0 ... count {
            let name = SDL.GetAudioDeviceNameS(ids[i])
            if String.IsNullOrEmpty(name) { return SoundOutputDevices() }
            devices[i] = SoundOutputDevice(res, ids[i], name)
          }
          ok = true
          return res
        } finally {
          SDL.Free(ids)
          if !ok { SDL.QuitSubSystem(AudioFlag) }
        }
      })

    internal func ReleaseOutputs(outputs SoundOutputDevices) {
      if outputs.Initialized { SdlRuntime.RequireMainThread("SoundOutputDevices.Dispose") }
      lock sharedGate {
        if outputs.Disposed { return }
        outputs.Disposed = true
        if outputs.Initialized { SDL.QuitSubSystem(AudioFlag) }
      }
    }
  }

  internal override func Release(owner SoundPlayer) {
    SdlRuntime.RequireMainThread("SoundPlayer.Dispose")
    lock sharedGate {
      ReleaseOwner(owner, () -> {
        SDL.CloseAudioDevice(device)
        SDL.QuitSubSystem(AudioFlag)
        sharedRuntimes.Remove(requestedDevice)
      })
    }
  }

  protected override func CreateVoice(sampleRate int32, channels int32, samples([]float32)?,
    read Func[[]float32, int32, int32]?, gain float32, bytes int32) SoundVoiceBase? {
    var spec = SDLAudioSpec{
      Format: BitConverter.IsLittleEndian ? SDLAudioFormat.F32Le : SDLAudioFormat.F32Be,
      Channels: channels, Freq: sampleRate,
    }
    let stream = SDL.CreateAudioStream(in spec, SDLAudioSpecPtr.Null)
    if stream.IsNull { return nil }
    let state = SoundVoice(stream, bytes, gain, channels, read)
    var ok = false
    try {
      if !SDL.SetAudioStreamGain(stream, gain) || !SDL.BindAudioStream(device, stream) { return nil }
      if let pcm = samples {
        let pin = GCHandle.Alloc(pcm, GCHandleType.Pinned)
        try { if !SDL.PutAudioStreamData(stream, pin.AddrOfPinnedObject(), bytes) { return nil } }
        finally { pin.Free() }
        state.Ended = true
        if !SDL.FlushAudioStream(stream) { return nil }
      } else if !state.Attach() { return nil }
      ok = true
      return state
    } finally { if !ok { state.Destroy() } }
  }

  protected override func PollStatus(state SoundVoiceBase) SoundPlaybackStatus {
    let v = SoundVoice(state)
    if v.Stream.IsNull { return v.Progress }
    if !SDL.LockAudioStream(v.Stream) { return SoundPlaybackStatus.NativeFailure }
    try {
      let p = v.Progress
      if p != SoundPlaybackStatus.Playing && p != SoundPlaybackStatus.Paused { return p }
      let (q, a) = (SDL.GetAudioStreamQueued(v.Stream), SDL.GetAudioStreamAvailable(v.Stream))
      if q < 0 || a < 0 { return SoundPlaybackStatus.NativeFailure }
      return v.Ended && q == 0 && a == 0 ? SoundPlaybackStatus.Completed : p
    } finally { SDL.UnlockAudioStream(v.Stream) }
  }

  internal override func Gain(playback SoundPlayback) float32 { lock gate { return playback.State.Level } }

  internal override func SetGain(playback SoundPlayback, gain float32) {
    SoundPlayer.ValidateGain(gain)
    lock gate {
      let s = SoundVoice(playback.State)
      if s.Stream.IsNull { return }
      if SDL.SetAudioStreamGain(s.Stream, gain) { s.Level = gain }
      else { StopVoice(playback, SoundPlaybackStatus.NativeFailure) }
    }
  }

  internal override func Pause(playback SoundPlayback, paused bool) {
    lock gate {
      let s = SoundVoice(playback.State)
      if s.Stream.IsNull { return }
      if paused { SDL.UnbindAudioStream(s.Stream) }
      if !SDL.LockAudioStream(s.Stream) {
        StopVoice(playback, SoundPlaybackStatus.NativeFailure)
        return
      }
      var resume = false
      try {
        if paused && s.Progress == SoundPlaybackStatus.Playing { s.Progress = SoundPlaybackStatus.Paused }
        else if !paused && s.Progress == SoundPlaybackStatus.Paused {
          s.Progress = SoundPlaybackStatus.Playing
          resume = true
        }
      } finally { SDL.UnlockAudioStream(s.Stream) }
      if resume && !SDL.BindAudioStream(device, s.Stream) {
        StopVoice(playback, SoundPlaybackStatus.NativeFailure)
      }
    }
  }

  protected override func DetachVoice(state SoundVoiceBase, progress SoundPlaybackStatus) bool {
    let v = SoundVoice(state)
    if v.Stream.IsNull { return false }
    v.Destroy()
    v.Progress = progress
    return true
  }
}
