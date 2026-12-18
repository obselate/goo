package Goo.Audio

import Goo
import System
import System.Buffers.Binary
import System.IO
import System.Runtime.CompilerServices

/// Owns immutable interleaved mono or stereo PCM for a short UI cue.
/// Prepare outside input/render callbacks. Limits: 30 seconds, 16 MiB of float PCM, 8000 through 192000 Hz.
public class SoundSource {
  internal let Samples []float32

  /// Copies finite samples and clamps them to -1 through 1. Non-finite input throws.
  public init(sampleRate int32, channels int32, samples []float32) {
    ArgumentNullException.ThrowIfNull(samples)
    Validate(sampleRate, channels, samples.Length)
    let copy = [samples.Length]float32
    for i in 0 ... samples.Length { copy[i] = Clamp(samples[i]) }
    Samples = copy
    SampleRate = sampleRate
    Channels = channels
  }

  private init(samples []float32, sampleRate int32, channels int32) {
    Samples = samples
    SampleRate = sampleRate
    Channels = channels
  }

  /// Gets sample frames per second.
  public prop SampleRate int32 { get; }

  /// Gets one for mono or two for stereo.
  public prop Channels int32 { get; }

  /// Gets the cue duration.
  public prop Duration TimeSpan {
    get -> TimeSpan.FromSeconds(float64(Samples.Length) / Channels / SampleRate)
  }

  shared {
    private const MaxBytes int32 = 16777216
    private func need(ok bool, msg string) { if !ok { throw InvalidDataException(msg) } }
    private func unsup(ok bool, msg string) { if !ok { throw NotSupportedException(msg) } }
    private func u16(b ReadOnlySpan[uint8], o int32) int32 ->
      int32(BinaryPrimitives.ReadUInt16LittleEndian(b.Slice(o, 2)))
    private func u32(b ReadOnlySpan[uint8], o int32) uint32 ->
      BinaryPrimitives.ReadUInt32LittleEndian(b.Slice(o, 4))

    internal func ValidateFormat(sampleRate int32, channels int32) {
      if sampleRate < 8000 || sampleRate > 192000 { throw ArgumentOutOfRangeException("sampleRate") }
      if channels is not (1 or 2) { throw ArgumentOutOfRangeException("channels") }
    }

    internal func Clamp(value float32) float32 ->
      Single.IsFinite(value) ? Math.Clamp(value, -1.0F, 1.0F)
        : throw ArgumentOutOfRangeException("samples", "PCM must be finite")

    private func Validate(sampleRate int32, channels int32, count int32) {
      ValidateFormat(sampleRate, channels)
      if count <= 0 || count % channels != 0 || count > MaxBytes / 4
        || int64(count) > int64(sampleRate) * channels * 30 {
        throw ArgumentOutOfRangeException("samples", "PCM exceeds cue size or duration limits")
      }
    }

    private func checkRiff(h ReadOnlySpan[uint8]) int64 {
      let len = h.Length >= 12 ? int64(u32(h, 4)) + 8 : 0L
      need(h.Length >= 12 && h.Length <= MaxBytes && len >= 12 && len <= MaxBytes
        && u32(h, 0) == 0x46464952u && u32(h, 8) == 0x45564157u, "Expected RIFF/WAVE within 16 MiB")
      return len
    }

    /// Reads a RIFF WAV, leaving the caller's stream open. Checks the 16 MiB limit before allocation.
    /// Supports 8/16/24-bit PCM and 32-bit float, including WAVE_FORMAT_EXTENSIBLE.
    /// Throws for malformed, oversized, truncated or unsupported input.
    public func LoadWav(stream Stream) SoundSource {
      ArgumentNullException.ThrowIfNull(stream)
      let header = [12]uint8
      stream.ReadExactly(header, 0, header.Length)
      return FromWav(BoundedInput.ReadAll(stream, int32(checkRiff(header)), "WAV", header))
    }

    /// Decodes 8/16/24-bit PCM or 32-bit float RIFF WAV, including EXTENSIBLE, within 16 MiB.
    /// Finite samples are clamped. Non-finite float samples throw.
    public func FromWav(encoded []uint8) SoundSource {
      ArgumentNullException.ThrowIfNull(encoded)
      return FromWav(encoded.AsSpan())
    }

    /// Decodes 8/16/24-bit PCM or 32-bit float RIFF WAV from a byte span, including EXTENSIBLE, within 16 MiB.
    /// Finite samples are clamped. Non-finite float samples throw.
    @OverloadResolutionPriority(1)
    public func FromWav(encoded ReadOnlySpan[uint8]) SoundSource {
      let end = checkRiff(encoded)
      need(end == encoded.Length, "WAV RIFF length does not match input")
      var (off, rate, ch, bits, fmt, dataOff, dataLen) = (12, 0, 0, 0, 0, -1, 0)
      while off < encoded.Length {
        need(encoded.Length - off >= 8, "Truncated WAV chunk header")
        let (kind, len) = (u32(encoded, off), int64(u32(encoded, off + 4)))
        off += 8
        let next = int64(off) + len + (len & 1)
        need(next <= end, "Truncated WAV chunk")
        if kind == 0x20746d66u {
          need(rate == 0 && len >= 16, "Invalid WAV format chunk")
          fmt = readFormat(encoded, off, int32(len))
          ch = u16(encoded, off + 2)
          let r = u32(encoded, off + 4)
          need(r >= 8000u && r <= 192000u, "Invalid WAV sample rate")
          rate = int32(r)
          bits = u16(encoded, off + 14)
          unsup(ch is (1 or 2) && ((fmt == 1 && bits is (8 or 16 or 24)) || (fmt == 3 && bits == 32)),
            "Expected mono/stereo 8/16/24-bit PCM or 32-bit float")
          let align = ch * bits / 8
          need(u16(encoded, off + 12) == align && u32(encoded, off + 8) == r * uint32(align),
            "Invalid WAV alignment or byte rate")
        } else if kind == 0x61746164u {
          need(dataOff < 0, "Multiple WAV data chunks")
          dataOff = off
          dataLen = int32(len)
        }
        off = int32(next)
      }
      need(rate != 0 && dataOff >= 0 && dataLen % (ch * bits / 8) == 0,
        "WAV is missing complete frames or its format")
      let (step, count) = (bits / 8, dataLen / (bits / 8))
      Validate(rate, ch, count)
      let samples = [count]float32
      for i in 0 ... count { samples[i] = decodeSample(encoded, dataOff + i * step, bits, fmt) }
      return SoundSource(samples, rate, ch)
    }

    private func readFormat(b ReadOnlySpan[uint8], o int32, len int32) int32 {
      var fmt = u16(b, o)
      if fmt == 0xFFFE {
        let extra = u16(b, o + 16)
        unsup(len >= 40 && extra >= 22 && extra <= len - 18, "Unsupported WAV extensible format")
        fmt = int32(u32(b, o + 24))
        let vb = u16(b, o + 18)
        need(vb > 0 && vb <= u16(b, o + 14) && (fmt != 3 || vb == 32), "Invalid WAV valid-bit count")
        unsup(u32(b, o + 28) == 0x00100000u && u32(b, o + 32) == 0xAA000080u
          && u32(b, o + 36) == 0x719B3800u, "Unsupported WAV subformat")
        let (mask, ch) = (u32(b, o + 20), u16(b, o + 2))
        unsup(mask == 0u || (ch == 1 && mask == 4u) || (ch == 2 && mask == 3u),
          "Unsupported WAV channel layout")
      }
      unsup(fmt is (1 or 3), "Compressed WAV is not supported")
      return fmt
    }

    private func decodeSample(b ReadOnlySpan[uint8], s int32, bits int32, fmt int32) float32 ->
      fmt == 3 ? Clamp(BitConverter.Int32BitsToSingle(int32(u32(b, s))))
        : bits == 8 ? float32(int32(b[s]) - 128) / 128.0F
        : bits == 16 ? float32(BinaryPrimitives.ReadInt16LittleEndian(b.Slice(s, 2))) / 32768.0F
        : float32((u16(b, s) | (int32(b[s + 2]) << 16)) << 8 >> 8) / 8388608.0F
  }
}
