package Goo

import System
import System.Buffers
import System.IO
import System.IO.Compression
import System.Threading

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

  /// Copies Width times Height times four bytes of row-major straight-alpha RGBA pixels.
  /// @param destination The buffer to receive straight RGBA bytes. Extra bytes are left unchanged.
  /// @exception ArgumentException when destination is too small.
  /// @exception ObjectDisposedException when this source is disposed.
  public func CopyStraightPixels(destination Span[uint8]) {
    guard let current = retainImage() else { throw ObjectDisposedException("ImageSource") }
    try {
      let pixels = ReadOnlySpan[uint8](current.Pixels())
      if destination.Length < pixels.Length { throw ArgumentException("Destination is too small", "destination") }
      UnpremultiplyRow(pixels, destination.Slice(0, pixels.Length))
    } finally { current.Release() }
  }

  /// Creates a new owned source containing the requested rectangular pixel crop.
  /// @param x The crop left edge in pixels.
  /// @param y The crop top edge in pixels.
  /// @param cropWidth The positive crop width in pixels.
  /// @param cropHeight The positive crop height in pixels.
  /// @returns A new owned image source with the cropped pixels.
  public func Crop(x int32, y int32, cropWidth int32, cropHeight int32) ImageSource {
    if x < 0 || x >= width { throw ArgumentOutOfRangeException("x") }
    if y < 0 || y >= height { throw ArgumentOutOfRangeException("y") }
    if cropWidth <= 0 || cropWidth > width - x { throw ArgumentOutOfRangeException("cropWidth") }
    if cropHeight <= 0 || cropHeight > height - y { throw ArgumentOutOfRangeException("cropHeight") }
    guard let current = retainImage() else { throw ObjectDisposedException("ImageSource") }
    try {
      let pixels = ReadOnlySpan[uint8](current.Pixels())
      let output = [cropWidth * cropHeight * 4]uint8
      let srcStride = width * 4
      let dstStride = cropWidth * 4
      let xOffset = x * 4
      for row in 0 ... cropHeight {
        pixels.Slice((y + row) * srcStride + xOffset, dstStride).CopyTo(output.AsSpan(row * dstStride, dstStride))
      }
      return Adopt(cropWidth, cropHeight, output)
    } finally { current.Release() }
  }

  /// Creates a new owned source resampled to the requested positive pixel dimensions.
  /// Returns a retained owner sharing pixels when dimensions match.
  /// @param targetWidth The positive output width in pixels.
  /// @param targetHeight The positive output height in pixels.
  /// @param cancellationToken Cancels resampling before completion.
  /// @returns A new owned image source at the target dimensions.
  public func Resize(targetWidth int32, targetHeight int32,
    cancellationToken CancellationToken = default(CancellationToken)) ImageSource {
      if targetWidth <= 0 { throw ArgumentOutOfRangeException("targetWidth") }
      if targetHeight <= 0 { throw ArgumentOutOfRangeException("targetHeight") }
      if int64(targetWidth) > Int64.MaxValue / int64(targetHeight) / int64(4)
        || int64(targetWidth) * int64(targetHeight) * 4 > Int32.MaxValue {
        throw ArgumentOutOfRangeException("targetWidth")
      }
      cancellationToken.ThrowIfCancellationRequested()
      if targetWidth == width && targetHeight == height { return RetainSource() }
      guard let current = retainImage() else { throw ObjectDisposedException("ImageSource") }
      try {
        let pixels = ReadOnlySpan[uint8](current.Pixels())
        let resized = RasterImageDecoder.Resample(pixels, width, height, targetWidth, targetHeight, 1, cancellationToken)
        return Adopt(targetWidth, targetHeight, resized)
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

  /// Writes this source as a straight-RGBA PNG directly to the destination stream without closing it.
  /// @param stream The writable destination stream.
  public func SavePng(stream Stream) {
    if Object.ReferenceEquals(stream, nil) { throw ArgumentNullException("stream") }
    guard let current = retainImage() else { throw ObjectDisposedException("ImageSource") }
    try { WritePng(stream, width, height, current.Pixels(), true, Int32.MaxValue) }
    finally { current.Release() }
  }

  /// Saves this source as a straight-RGBA PNG file at the given local path.
  /// @param path The destination file path.
  public func SavePng(path string) {
    if String.IsNullOrWhiteSpace(path) { throw ArgumentException("A destination path is required", "path") }
    using let file = File.Create(path)
    SavePng(file)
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

    internal func UnpremultiplyRow(source ReadOnlySpan[uint8], target Span[uint8]) {
      var offset = 0
      while offset < source.Length {
        let alpha = int32(source[offset + 3])
        if alpha == 255 {
          target[offset] = source[offset]
          target[offset + 1] = source[offset + 1]
          target[offset + 2] = source[offset + 2]
          target[offset + 3] = 255
        } else if alpha == 0 {
          target[offset] = 0
          target[offset + 1] = 0
          target[offset + 2] = 0
          target[offset + 3] = 0
        } else {
          let half = alpha >> 1
          target[offset] = uint8(Math.Min(255, (int32(source[offset]) * 255 + half) / alpha))
          target[offset + 1] = uint8(Math.Min(255, (int32(source[offset + 1]) * 255 + half) / alpha))
          target[offset + 2] = uint8(Math.Min(255, (int32(source[offset + 2]) * 255 + half) / alpha))
          target[offset + 3] = uint8(alpha)
        }
        offset += 4
      }
    }

    private func CompressRows(width int32, height int32, pixels ReadOnlySpan[uint8],
      premultiplied bool, maxCompressed int32, stride int32) MemoryStream {
      let rowBytes = checked(width * 4)
      let rowStride = if stride == 0 { rowBytes } else { stride }
      let compressed = MemoryStream()
      var ok = false
      let rented = if premultiplied { ArrayPool[uint8].Shared.Rent(rowBytes) } else { Array.Empty[uint8]() }
      try {
        let zlib = ZLibStream(compressed, CompressionLevel.Fastest, true)
        try {
          let straight = if premultiplied { rented.AsSpan(0, rowBytes) } else { Span[uint8].Empty }
          for row in 0 ... height {
            zlib.WriteByte(PngFilterNone)
            let source = pixels.Slice(row * rowStride, rowBytes)
            if premultiplied {
              UnpremultiplyRow(source, straight)
              zlib.Write(straight)
            } else { zlib.Write(source) }
            if compressed.Length > maxCompressed { throw ClipboardLimitException("Encoded PNG exceeds its byte limit") }
          }
        } finally { zlib.Dispose() }
        if compressed.Length > maxCompressed { throw ClipboardLimitException("Encoded PNG exceeds its byte limit") }
        ok = true
        return compressed
      } finally {
        if premultiplied { ArrayPool[uint8].Shared.Return(rented) }
        if !ok { compressed.Dispose() }
      }
    }

    internal func EncodePng(width int32, height int32, pixels ReadOnlySpan[uint8],
      premultiplied bool, maxBytes int32, stride int32 = 0) []uint8 {
      using let compressed = CompressRows(width, height, pixels, premultiplied, maxBytes - PngFixedOverheadBytes, stride)
      let compressedLength = int32(compressed.Length)
      let encoded = [compressedLength + PngFixedOverheadBytes]uint8
      pngSignature.CopyTo(encoded, 0)
      var cursor = PngSignatureBytes
      let header = [PngIhdrLength]uint8
      BuildIhdr(header, width, height)
      WriteChunk(encoded, ref cursor, ihdrChunk, header)
      WriteChunk(encoded, ref cursor, idatChunk, ReadOnlySpan[uint8](compressed.GetBuffer(), 0, compressedLength))
      WriteChunk(encoded, ref cursor, iendChunk, ReadOnlySpan[uint8].Empty)
      return encoded
    }

    internal func WritePng(stream Stream, width int32, height int32, pixels ReadOnlySpan[uint8],
      premultiplied bool, maxBytes int32, stride int32 = 0) {
      using let compressed = CompressRows(width, height, pixels, premultiplied, maxBytes - PngFixedOverheadBytes, stride)
      let compressedLength = int32(compressed.Length)
      stream.Write(pngSignature)
      let header = [PngIhdrLength]uint8
      BuildIhdr(header, width, height)
      WriteStreamChunk(stream, ihdrChunk, header)
      WriteStreamChunk(stream, idatChunk, ReadOnlySpan[uint8](compressed.GetBuffer(), 0, compressedLength))
      WriteStreamChunk(stream, iendChunk, ReadOnlySpan[uint8].Empty)
    }

    private func BuildIhdr(header []uint8, width int32, height int32) {
      Put32(header, 0, uint32(width))
      Put32(header, 4, uint32(height))
      header[8] = PngBitDepth8
      header[9] = PngColorTypeRgba
    }

    private func WriteChunk(output []uint8, ref cursor int32, kind []uint8, bytes ReadOnlySpan[uint8]) {
      Put32(output, cursor, uint32(bytes.Length))
      cursor += 4
      kind.CopyTo(output, cursor)
      cursor += 4
      bytes.CopyTo(output.AsSpan(cursor, bytes.Length))
      cursor += bytes.Length
      Put32(output, cursor, ChunkCrc(kind, bytes))
      cursor += 4
    }

    private func WriteStreamChunk(stream Stream, kind []uint8, bytes ReadOnlySpan[uint8]) {
      let prefix = [8]uint8
      Put32(prefix, 0, uint32(bytes.Length))
      kind.CopyTo(prefix, 4)
      stream.Write(prefix)
      if bytes.Length > 0 { stream.Write(bytes) }
      let suffix = [4]uint8
      Put32(suffix, 0, ChunkCrc(kind, bytes))
      stream.Write(suffix)
    }

    private func ChunkCrc(kind []uint8, bytes ReadOnlySpan[uint8]) uint32 {
      var crc = 0xFFFFFFFFu
      for value in kind { crc = RasterImageDecoder.CrcUpdate(crc, value) }
      for value in bytes { crc = RasterImageDecoder.CrcUpdate(crc, value) }
      return crc ^ 0xFFFFFFFFu
    }

    private func Put32(bytes []uint8, offset int32, value uint32) {
      bytes[offset] = uint8(value >> 24)
      bytes[offset + 1] = uint8(value >> 16)
      bytes[offset + 2] = uint8(value >> 8)
      bytes[offset + 3] = uint8(value)
    }
  }
}
