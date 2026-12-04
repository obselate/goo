package Goo

import System
import System.IO
import System.IO.Compression

public partial class ImageSource {
  /// Copies Width times Height times four bytes of row-major premultiplied RGBA pixels.
  /// The copy is synchronous and can run outside the UI thread.
  /// @param destination The buffer to receive the pixels. Extra bytes are left unchanged.
  /// @exception ArgumentException when destination is too small.
  /// @exception ObjectDisposedException when this source is disposed.
  public func CopyPixels(destination Span[uint8]) {
    guard let current = retainImage() else { throw ObjectDisposedException("ImageSource") }
    try {
      if !ReadOnlySpan[uint8](current.Pixels()).TryCopyTo(destination) {
        throw ArgumentException("Destination is too small", "destination")
      }
    } finally { current.Release() }
  }

  /// Encodes this source as owned PNG bytes with straight RGBA pixels.
  /// Encoding is synchronous and can run outside the UI thread.
  /// @returns The encoded PNG bytes.
  /// @exception ObjectDisposedException when this source is disposed.
  public func EncodePng() []uint8 {
    guard let current = retainImage() else { throw ObjectDisposedException("ImageSource") }
    try { return EncodePng(width, height, current.Pixels(), true, Int32.MaxValue) }
    finally { current.Release() }
  }

  shared {
    private const PngSignatureBytes int32 = 8
    private const PngIhdrLength int32 = 13
    private const PngFixedOverheadBytes int32 = 57
    private const PngBitDepth8 uint8 = 8
    private const PngColorTypeRgba uint8 = 6
    private const PngFilterNone uint8 = 0
    private let pngSignature []uint8 = []uint8{137, 80, 78, 71, 13, 10, 26, 10}
    private let ihdrChunk []uint8 = []uint8{uint8('I'), uint8('H'), uint8('D'), uint8('R')}
    private let idatChunk []uint8 = []uint8{uint8('I'), uint8('D'), uint8('A'), uint8('T')}
    private let iendChunk []uint8 = []uint8{uint8('I'), uint8('E'), uint8('N'), uint8('D')}

    internal func EncodePng(width int32, height int32, pixels ReadOnlySpan[uint8],
      premultiplied bool, maxBytes int32, stride int32 = 0) []uint8 {
      let rowBytes = checked(width * 4)
      let rowStride = if stride == 0 { rowBytes } else { stride }
      let maxCompressed = maxBytes - PngFixedOverheadBytes
      using let compressed = MemoryStream()
      let zlib = ZLibStream(compressed, CompressionLevel.Fastest, true)
      let straight = if premultiplied { [rowBytes]uint8 } else { Array.Empty[uint8]() }
      try {
        for row in 0 ... height {
          zlib.WriteByte(PngFilterNone)
          let source = pixels.Slice(row * rowStride, rowBytes)
          if premultiplied {
            for column in 0 ... width {
              let offset = column * 4
              let alpha = int32(source[offset + 3])
              if alpha == 255 {
                straight[offset] = source[offset]
                straight[offset + 1] = source[offset + 1]
                straight[offset + 2] = source[offset + 2]
                straight[offset + 3] = 255
              } else if alpha == 0 {
                straight[offset] = 0
                straight[offset + 1] = 0
                straight[offset + 2] = 0
                straight[offset + 3] = 0
              } else {
                let half = alpha >> 1
                straight[offset] = uint8(Math.Min(255, (int32(source[offset]) * 255 + half) / alpha))
                straight[offset + 1] = uint8(Math.Min(255, (int32(source[offset + 1]) * 255 + half) / alpha))
                straight[offset + 2] = uint8(Math.Min(255, (int32(source[offset + 2]) * 255 + half) / alpha))
                straight[offset + 3] = uint8(alpha)
              }
            }
            zlib.Write(straight)
          } else { zlib.Write(source) }
          if compressed.Length > maxCompressed { throw ClipboardLimitException("Encoded PNG exceeds its byte limit") }
        }
      } finally { zlib.Dispose() }
      if compressed.Length > maxCompressed { throw ClipboardLimitException("Encoded PNG exceeds its byte limit") }
      let compressedLength = int32(compressed.Length)
      let encoded = [compressedLength + PngFixedOverheadBytes]uint8
      pngSignature.CopyTo(encoded, 0)
      var cursor = PngSignatureBytes
      let header = [PngIhdrLength]uint8
      Put32(header, 0, uint32(width))
      Put32(header, 4, uint32(height))
      header[8] = PngBitDepth8
      header[9] = PngColorTypeRgba
      WriteChunk(encoded, ref cursor, ihdrChunk, header)
      WriteChunk(encoded, ref cursor, idatChunk, ReadOnlySpan[uint8](compressed.GetBuffer(), 0, compressedLength))
      WriteChunk(encoded, ref cursor, iendChunk, ReadOnlySpan[uint8].Empty)
      return encoded
    }

    private func WriteChunk(output []uint8, ref cursor int32, kind []uint8, bytes ReadOnlySpan[uint8]) {
      Put32(output, cursor, uint32(bytes.Length))
      cursor += 4
      kind.CopyTo(output, cursor)
      cursor += 4
      bytes.CopyTo(output.AsSpan(cursor, bytes.Length))
      cursor += bytes.Length
      var crc = 0xFFFFFFFFu
      for value in kind { crc = RasterImageDecoder.CrcUpdate(crc, value) }
      for value in bytes { crc = RasterImageDecoder.CrcUpdate(crc, value) }
      Put32(output, cursor, crc ^ 0xFFFFFFFFu)
      cursor += 4
    }

    private func Put32(bytes []uint8, offset int32, value uint32) {
      bytes[offset] = uint8(value >> 24)
      bytes[offset + 1] = uint8(value >> 16)
      bytes[offset + 2] = uint8(value >> 8)
      bytes[offset + 3] = uint8(value)
    }
  }
}
