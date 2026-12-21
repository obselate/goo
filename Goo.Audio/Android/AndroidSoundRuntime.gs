package Goo.Audio

import Goo
import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading

internal class AndroidSoundVoice : SoundVoiceBase {
  internal let SampleRate int32
  internal let Samples ([]float32)?
  internal var FramePos float64
  internal var StreamFramesBuffered int32
  internal var StreamReadPos float64
  internal var StreamEnded bool
  internal var Attached bool = true

  internal init(sampleRate int32, channels int32, samples([]float32)?,
    read Func[[]float32, int32, int32]?, gain float32, bytes int32)
    : base(bytes, gain, channels, read, read != nil) {
    SampleRate = sampleRate
    Samples = samples
  }
}

internal unsafe class AndroidSoundRuntime : SoundBackend {
  private const DirectionOutput int32 = 0
  private const FormatPcmFloat int32 = 2
  private const PerformanceModeLowLatency int32 = 12
  private const UsageMedia int32 = 1
  private const ContentTypeMusic int32 = 2
  private const StateDisconnected int32 = 13
  private const ErrDisconnected int32 = -899
  private const OutputChannels int32 = 2

  private let mixGate object = Object()
  private let activeVoices List[AndroidSoundVoice] = List[AndroidSoundVoice](SoundPlayer.MaxVoices)
  private let wake AutoResetEvent = AutoResetEvent(false)
  private var mixerThread Thread?
  private var shutdown bool
  private var stream nint
  private var streamStarted bool
  private var outputRate int32 = 48000
  private var mixFrames int32 = 512
  private var reportedActive bool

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
          let rt = AndroidSoundRuntime()
          if !rt.openOutputStream() { return nil }
          rt.startMixerThread()
          sharedRuntime = rt
          return SoundPlayer(rt)
        } catch (e Exception) when e is DllNotFoundException || e is EntryPointNotFoundException { return nil }
      }
    }

    @DllImport("libaaudio.so", EntryPoint: "AAudio_createStreamBuilder")
    private func CreateBuilder(builder *nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_delete")
    private func DeleteBuilder(builder nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setDirection")
    private func SetDirection(builder nint, direction int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setChannelCount")
    private func SetChannels(builder nint, channels int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setFormat")
    private func SetFormat(builder nint, format int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setPerformanceMode")
    private func SetPerformanceMode(builder nint, mode int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setUsage")
    private func SetUsage(builder nint, usage int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_setContentType")
    private func SetContentType(builder nint, contentType int32);
    @DllImport("libaaudio.so", EntryPoint: "AAudioStreamBuilder_openStream")
    private func OpenStream(builder nint, stream *nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_close")
    private func CloseStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_requestStart")
    private func StartStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_requestPause")
    private func PauseStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_requestStop")
    private func StopStream(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_getState")
    private func StreamState(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_getSampleRate")
    private func GetSampleRate(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_getFramesPerBurst")
    private func GetFramesPerBurst(stream nint) int32;
    @DllImport("libaaudio.so", EntryPoint: "AAudioStream_write")
    private func WriteStream(stream nint, buffer nint, frames int32, timeoutNanoseconds int64) int32;
  }

  private func openOutputStream() bool {
    var b nint
    if CreateBuilder(&b) != 0 { return false }
    try {
      SetDirection(b, DirectionOutput)
      SetChannels(b, OutputChannels)
      SetFormat(b, FormatPcmFloat)
      SetPerformanceMode(b, PerformanceModeLowLatency)
      SetUsage(b, UsageMedia)
      SetContentType(b, ContentTypeMusic)
      var s nint
      if OpenStream(b, &s) != 0 || s == nint(0) { return false }
      let rate = GetSampleRate(s)
      let burst = GetFramesPerBurst(s)
      stream = s
      streamStarted = false
      outputRate = rate >= 8000 && rate <= 192000 ? rate : 48000
      mixFrames = burst > 0 ? Math.Clamp(burst * 2, 256, SoundBackend.StreamFrames) : 512
      return true
    } finally { DeleteBuilder(b) }
  }

  private func closeOutputStream() {
    if stream != nint(0) {
      if streamStarted { StopStream(stream) }
      CloseStream(stream)
      stream = nint(0)
      streamStarted = false
    }
  }

  private func recoverDisconnectedStream() bool {
    closeOutputStream()
    if !openOutputStream() { return false }
    if StartStream(stream) != 0 {
      closeOutputStream()
      return false
    }
    streamStarted = true
    return true
  }

  private func startMixerThread() {
    AndroidAudioPolicyBridge.RegisterRuntime(
      () -> { wake.Set() },
      () -> { pauseAllPlayingVoices() })
    let t = Thread(mixerLoop)
    t.IsBackground = true
    t.Name = "Goo.Audio.AAudioMixer"
    mixerThread = t
    t.Start()
  }

  private func pauseAllPlayingVoices() {
    lock mixGate {
      for i in 0 ... activeVoices.Count {
        if activeVoices[i].Progress == SoundPlaybackStatus.Playing {
          activeVoices[i].Progress = SoundPlaybackStatus.Paused
        }
      }
    }
    wake.Set()
  }

  private func syncPlaybackActive(active bool) {
    if reportedActive == active { return }
    reportedActive = active
    AndroidAudioPolicyBridge.ReportPlaybackActive(active)
  }

  private func mixerLoop() {
    let mixBuf = [SoundBackend.StreamFrames * OutputChannels]float32
    let pin = GCHandle.Alloc(mixBuf, GCHandleType.Pinned)
    try {
      while true {
        var hasPlaying = false
        var framesToMix = 512
        var rate = 48000
        lock mixGate {
          if shutdown { break }
          framesToMix = Math.Clamp(mixFrames, 128, SoundBackend.StreamFrames)
          rate = outputRate
          for i in 0 ... activeVoices.Count {
            if activeVoices[i].Progress == SoundPlaybackStatus.Playing {
              hasPlaying = true
              break
            }
          }
        }
        if !hasPlaying {
          syncPlaybackActive(false)
          if stream != nint(0) && streamStarted {
            PauseStream(stream)
            streamStarted = false
          }
          wake.WaitOne(200)
          continue
        }
        syncPlaybackActive(true)
        if AndroidAudioPolicyBridge.IsSuspended {
          if stream != nint(0) && streamStarted {
            PauseStream(stream)
            streamStarted = false
          }
          wake.WaitOne(200)
          continue
        }
        if stream == nint(0) && !openOutputStream() {
          failAllPlayingVoices()
          continue
        }
        if StreamState(stream) == StateDisconnected {
          if !recoverDisconnectedStream() {
            failAllPlayingVoices()
            continue
          }
          framesToMix = Math.Clamp(mixFrames, 128, SoundBackend.StreamFrames)
          rate = outputRate
        }
        if !streamStarted {
          if StartStream(stream) != 0 && !recoverDisconnectedStream() {
            failAllPlayingVoices()
            continue
          }
          streamStarted = true
        }
        Array.Clear(mixBuf, 0, framesToMix * OutputChannels)
        lock mixGate {
          if shutdown { break }
          for var i = activeVoices.Count - 1; i >= 0; i-- {
            let v = activeVoices[i]
            if v.Progress != SoundPlaybackStatus.Playing { continue }
            mixVoice(v, mixBuf, framesToMix, rate)
          }
        }
        let duck = AndroidAudioPolicyBridge.DuckGain
        for i in 0 ... framesToMix * OutputChannels {
          mixBuf[i] = SoundSource.Clamp(mixBuf[i] * duck)
        }
        var written = 0
        while written < framesToMix {
          if Volatile.Read(in shutdown) { break }
          let ptr = pin.AddrOfPinnedObject() + nint(written * OutputChannels * 4)
          let n = WriteStream(stream, ptr, framesToMix - written, 50_000_000L)
          if n == ErrDisconnected || (n < 0 && StreamState(stream) == StateDisconnected) {
            if recoverDisconnectedStream() { break }
            failAllPlayingVoices()
            break
          }
          if n < 0 {
            failAllPlayingVoices()
            break
          }
          written += n
        }
      }
    } catch (_ Exception) {
      failAllPlayingVoices()
    } finally {
      syncPlaybackActive(false)
      AndroidAudioPolicyBridge.RegisterRuntime(nil, nil)
      closeOutputStream()
      pin.Free()
    }
  }

  private func failAllPlayingVoices() {
    lock mixGate {
      for i in 0 ... activeVoices.Count {
        if activeVoices[i].Progress == SoundPlaybackStatus.Playing {
          activeVoices[i].Progress = SoundPlaybackStatus.NativeFailure
        }
      }
    }
  }

  private func mixVoice(v AndroidSoundVoice, dst []float32, outFrames int32, outRate int32) {
    let ratio = float64(v.SampleRate) / float64(outRate)
    let gain = v.Level
    if let pcm = v.Samples {
      let totalFrames = pcm.Length / v.Channels
      if totalFrames <= 0 {
        v.Progress = SoundPlaybackStatus.Completed
        return
      }
      var pos = v.FramePos
      for f in 0 ... outFrames {
        let idx = int32(pos)
        if idx >= totalFrames {
          v.Progress = SoundPlaybackStatus.Completed
          break
        }
        let frac = float32(pos - float64(idx))
        let nextIdx = idx + 1 < totalFrames ? idx + 1 : idx
        let outBase = f * OutputChannels
        if v.Channels == 1 {
          let s = (pcm[idx] + (pcm[nextIdx] - pcm[idx]) * frac) * gain
          dst[outBase] += s
          dst[outBase + 1] += s
        } else {
          let i0 = idx * 2
          let i1 = nextIdx * 2
          dst[outBase] += (pcm[i0] + (pcm[i1] - pcm[i0]) * frac) * gain
          dst[outBase + 1] += (pcm[i0 + 1] + (pcm[i1 + 1] - pcm[i0 + 1]) * frac) * gain
        }
        pos += ratio
      }
      v.FramePos = pos
      if int32(pos) >= totalFrames { v.Progress = SoundPlaybackStatus.Completed }
      return
    }
    try {
      var outIdx = 0
      while outIdx < outFrames {
        let avail = v.StreamFramesBuffered
        let idx = int32(v.StreamReadPos)
        if idx >= avail {
          if v.StreamEnded {
            v.Progress = SoundPlaybackStatus.Completed
            return
          }
          let read = v.ReadStream(SoundBackend.StreamFrames, 1.0F)
          if read == 0 {
            v.StreamEnded = true
            v.Progress = SoundPlaybackStatus.Completed
            return
          }
          v.StreamFramesBuffered = read
          v.StreamReadPos = v.StreamReadPos - float64(avail)
          if v.StreamReadPos < 0.0 { v.StreamReadPos = 0.0 }
          continue
        }
        let src = v.Buffer
        let outBase = outIdx * OutputChannels
        if v.Channels == 1 {
          let s = src[idx] * gain
          dst[outBase] += s
          dst[outBase + 1] += s
        } else {
          let s0 = idx * 2
          dst[outBase] += src[s0] * gain
          dst[outBase + 1] += src[s0 + 1] * gain
        }
        v.StreamReadPos += ratio
        outIdx++
      }
    } catch (_ Exception) {
      v.Progress = SoundPlaybackStatus.SourceFailure
    }
  }

  protected override func CreateVoice(sampleRate int32, channels int32, samples([]float32)?,
    read Func[[]float32, int32, int32]?, gain float32, bytes int32) SoundVoiceBase? {
    let state = AndroidSoundVoice(sampleRate, channels, samples, read, gain, bytes)
    lock mixGate {
      if shutdown { return nil }
      activeVoices.Add(state)
    }
    return state
  }

  protected override func StartVoice(state SoundVoiceBase) { wake.Set() }

  protected override func PollStatus(state SoundVoiceBase) SoundPlaybackStatus {
    let v = AndroidSoundVoice(state)
    lock mixGate { return v.Progress }
  }

  internal override func Gain(playback SoundPlayback) float32 {
    let v = AndroidSoundVoice(playback.State)
    lock mixGate { return v.Level }
  }

  internal override func SetGain(playback SoundPlayback, gain float32) {
    SoundPlayer.ValidateGain(gain)
    let v = AndroidSoundVoice(playback.State)
    lock mixGate { if v.Attached { v.Level = gain } }
  }

  internal override func Pause(playback SoundPlayback, paused bool) {
    let v = AndroidSoundVoice(playback.State)
    var wakeMixer = false
    lock mixGate {
      if !v.Attached { return }
      if paused && v.Progress == SoundPlaybackStatus.Playing {
        v.Progress = SoundPlaybackStatus.Paused
      } else if !paused && v.Progress == SoundPlaybackStatus.Paused {
        v.Progress = SoundPlaybackStatus.Playing
        wakeMixer = true
      }
    }
    if wakeMixer { wake.Set() }
  }

  internal override func Release(owner SoundPlayer) {
    var threadToJoin Thread?
    lock sharedGate {
      ReleaseOwner(owner, () -> {
        sharedRuntime = nil
        lock mixGate { shutdown = true }
        wake.Set()
        threadToJoin = mixerThread
        mixerThread = nil
      })
    }
    threadToJoin?.Join(2000)
    if threadToJoin != nil { wake.Dispose() }
  }

  protected override func DetachVoice(state SoundVoiceBase, progress SoundPlaybackStatus) bool {
    let v = AndroidSoundVoice(state)
    lock mixGate {
      if !v.Attached { return false }
      v.Attached = false
      v.Progress = progress
      activeVoices.Remove(v)
      return true
    }
  }
}
