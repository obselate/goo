package Goo

import System
import System.IO
import System.Threading

internal shared class BoundedInput {
  private const ChunkBytes int32 = 65536

  internal func ReadFile(path string, limitBytes int32, what string) []uint8 {
    using let stream = File.OpenRead(path)
    return ReadAll(stream, limitBytes, what)
  }

  internal func ReadAll(stream Stream, limitBytes int32, what string) []uint8 ->
    ReadAll(stream, limitBytes, what, Array.Empty[uint8]())

  internal func ReadAll(stream Stream, limitBytes int32, what string, prefix []uint8) []uint8 {
    using let buf = readPooled(stream, limitBytes, what, CancellationToken.None, prefix)
    return buf.Length == 0 ? Array.Empty[uint8]() : buf.Buffer.AsSpan(0, buf.Length).ToArray()
  }

  internal func ReadAll(stream Stream, limitBytes int32, what string, token CancellationToken) PooledByteBuffer ->
    readPooled(stream, limitBytes, what, token, Array.Empty[uint8]())

  private func readPooled(
    stream Stream, limitBytes int32, what string, token CancellationToken, prefix []uint8
  ) PooledByteBuffer {
    if limitBytes < 0 { throw ArgumentOutOfRangeException("limitBytes") }
    token.ThrowIfCancellationRequested()
    if prefix.Length > limitBytes { throw InvalidDataException("$what exceeds $limitBytes bytes") }
    var cap = prefix.Length == 0 ? Math.Max(1, Math.Min(ChunkBytes, limitBytes)) : limitBytes
    if stream.CanSeek {
      let rem = stream.Length - stream.Position
      if rem > limitBytes - prefix.Length { throw InvalidDataException("$what exceeds $limitBytes bytes") }
      cap = Math.Max(1, int32(Math.Max(0L, rem)) + prefix.Length)
    }
    let buf = PooledByteBuffer(cap)
    try {
      if prefix.Length != 0 { buf.Append(prefix) }
      while true {
        token.ThrowIfCancellationRequested()
        if buf.Length == limitBytes {
          if stream.ReadByte() >= 0 { throw InvalidDataException("$what exceeds $limitBytes bytes") }
          return buf
        }
        let count = buf.ReserveTail(Math.Min(ChunkBytes, limitBytes - buf.Length), limitBytes)
        let n = stream.Read(buf.Buffer, buf.Length, count)
        if n == 0 { return buf }
        buf.Length += n
      }
    } catch {
      buf.Dispose()
      rethrow
    }
  }
}
