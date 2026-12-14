package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Buffers
import System.IO
import System.Runtime.InteropServices

@DllImport("goo-harfbuzz-gpu", EntryPoint: "goo_image_decode_rgba", CallingConvention: CallingConvention.Cdecl)
internal unsafe func goo_image_decode_rgba(data * uint8, length int32, out width int32, out height int32) * uint8;

@DllImport("goo-harfbuzz-gpu", EntryPoint: "goo_image_get_info", CallingConvention: CallingConvention.Cdecl)
internal func goo_image_get_info(ref data uint8, length int32, out width int32, out height int32) int32;

@DllImport("goo-harfbuzz-gpu", EntryPoint: "goo_image_realloc", CallingConvention: CallingConvention.Cdecl)
internal unsafe func goo_image_realloc(memory * uint8, size nuint) * uint8;

@DllImport("goo-harfbuzz-gpu", EntryPoint: "goo_image_free", CallingConvention: CallingConvention.Cdecl)
internal unsafe func goo_image_free(pixels * uint8) void;

@DllImport("goo-harfbuzz-gpu", EntryPoint: "goo_image_free", CallingConvention: CallingConvention.Cdecl)
internal func goo_image_free_handle(pixels nint) void;

internal sealed class PooledByteBuffer : IDisposable {
  private var buffer []uint8
  internal var Length int32

  internal prop Buffer []uint8 { get -> buffer }

  internal init(initialCapacity int32) {
    buffer = ArrayPool[uint8].Shared.Rent(Math.Max(initialCapacity, 1))
  }

  private func Reserve(size int32) {
    if size <= buffer.Length { return }
    let grown = ArrayPool[uint8].Shared.Rent(size)
    if Length > 0 { System.Buffer.BlockCopy(buffer, 0, grown, 0, Length) }
    ArrayPool[uint8].Shared.Return(buffer)
    buffer = grown
  }

  internal func ReserveTail(maximum int32, limit int32 = Int32.MaxValue) int32 {
    if Length == buffer.Length {
      let target = int32(Math.Min(Math.Max(int64(buffer.Length) * 2L, int64(Length) + 1L), int64(limit)))
      Reserve(target)
    }
    return Math.Min(buffer.Length - Length, maximum)
  }

  internal func Append(source ReadOnlySpan[uint8]) {
    if source.IsEmpty { return }
    let required = int64(Length) + int64(source.Length)
    if required > int64(Int32.MaxValue) { throw InvalidDataException("Image buffer exceeds maximum size") }
    if int32(required) > buffer.Length {
      let grown = Math.Min(int64(Int32.MaxValue), Math.Max(int64(buffer.Length) * 2L, required))
      Reserve(int32(grown))
    }
    source.CopyTo(Span[uint8](buffer, Length, buffer.Length - Length))
    Length += source.Length
  }

  internal func Stream() Stream -> MemoryStream(buffer, 0, Length, writable: false)

  public func Dispose() {
    if buffer.Length != 0 {
      ArrayPool[uint8].Shared.Return(buffer)
      buffer = Array.Empty[uint8]()
    }
    Length = 0
  }
}

private sealed class NativeImageHandle : SafeHandleZeroOrMinusOneIsInvalid {
  internal init(pixels nint) : base(true) {
    SetHandle(pixels)
  }

  protected override func ReleaseHandle() bool {
    goo_image_free_handle(handle)
    return true
  }
}

internal unsafe sealed class NativeImage : IDisposable {
  shared {
    internal func Decode(encoded ReadOnlySpan[uint8]) NativeImage {
      var width int32
      var height int32
      fixed data * uint8 = encoded {
        let pixels = goo_image_decode_rgba(data, encoded.Length, out width, out height)
        if pixels == nil { throw InvalidDataException("Image decoder returned no image") }
        if width <= 0 || height <= 0 || int64(width) * height * 4 > Int32.MaxValue {
          goo_image_free(pixels)
          throw InvalidDataException("Image decoder returned an invalid raster")
        }
        return NativeImage(pixels, width, height)
      }
    }

    internal func Allocate(width int32, height int32) NativeImage {
      if width <= 0 || height <= 0 || int64(width) * height * 4 > Int32.MaxValue {
        throw InvalidDataException("Image has invalid raster dimensions")
      }
      let pixels = goo_image_realloc(nil, nuint(int64(width) * height * 4))
      if pixels == nil { throw OutOfMemoryException() }
      return NativeImage(pixels, width, height)
    }
  }

  private let handle NativeImageHandle
  private var pixels * uint8
  internal let Width int32
  internal let Height int32

  internal prop Pointer * uint8 { get -> pixels }
  internal prop Pixels Span[uint8] { get -> Span[uint8](pixels, if pixels == nil { 0 } else { Width * Height * 4 }) }

  private init(pixels * uint8, width int32, height int32) {
    handle = NativeImageHandle(nint(pixels))
    this.pixels = pixels
    Width = width
    Height = height
  }

  public func Dispose() {
    pixels = nil
    handle.Dispose()
  }
}
