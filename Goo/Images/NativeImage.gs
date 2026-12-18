package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Buffers
import System.IO
import System.Runtime.InteropServices

@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal unsafe func goo_image_decode_rgba(data * uint8, len int32, out w int32, out h int32) * uint8;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func goo_image_get_info(ref data uint8, len int32, out w int32, out h int32) int32;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal unsafe func goo_image_realloc(memory * uint8, size nuint) * uint8;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal unsafe func goo_image_free(pixels * uint8) void;
@DllImport("goo-harfbuzz-gpu", EntryPoint: "goo_image_free", CallingConvention: CallingConvention.Cdecl)
internal func goo_image_free_handle(pixels nint) void;

internal sealed class PooledByteBuffer(initialCapacity int32) : IDisposable {
  private var buffer []uint8 = ArrayPool[uint8].Shared.Rent(Math.Max(initialCapacity, 1))
  internal var Length int32
  internal prop Buffer []uint8 { get -> buffer }

  private func grow(minReq int64, limit int32) {
    let size = int32(Math.Min(Math.Max(int64(buffer.Length) * 2L, minReq), int64(limit)))
    if size <= buffer.Length { return }
    let grown = ArrayPool[uint8].Shared.Rent(size)
    if Length > 0 { System.Buffer.BlockCopy(buffer, 0, grown, 0, Length) }
    ArrayPool[uint8].Shared.Return(buffer)
    buffer = grown
  }

  internal func ReserveTail(max int32, limit int32 = Int32.MaxValue) int32 {
    if Length == buffer.Length { grow(int64(Length) + 1L, limit) }
    return Math.Min(buffer.Length - Length, max)
  }

  internal func Append(src ReadOnlySpan[uint8]) {
    if src.IsEmpty { return }
    let req = int64(Length) + src.Length
    if req > Int32.MaxValue { throw InvalidDataException("Image buffer overflow") }
    if int32(req) > buffer.Length { grow(req, Int32.MaxValue) }
    src.CopyTo(Span[uint8](buffer, Length, buffer.Length - Length))
    Length += src.Length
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
  internal init(pixels nint) : base(true) { SetHandle(pixels) }
  protected override func ReleaseHandle() bool {
    goo_image_free_handle(handle)
    return true
  }
}

internal unsafe sealed class NativeImage : IDisposable {
  shared {
    private func validDims(w int32, h int32) bool -> w > 0 && h > 0 && int64(w) * h * 4 <= Int32.MaxValue

    internal func Decode(encoded ReadOnlySpan[uint8]) NativeImage {
      fixed data * uint8 = encoded {
        let p = goo_image_decode_rgba(data, encoded.Length, out var w, out var h)
        if p == nil { throw InvalidDataException("Image decode failed") }
        if !validDims(w, h) {
          goo_image_free(p)
          throw InvalidDataException("Invalid decoded raster")
        }
        return NativeImage(p, w, h)
      }
    }

    internal func Allocate(width int32, height int32) NativeImage {
      if !validDims(width, height) { throw InvalidDataException("Invalid raster dimensions") }
      let p = goo_image_realloc(nil, nuint(int64(width) * height * 4))
      return p == nil ? throw OutOfMemoryException() : NativeImage(p, width, height)
    }
  }

  private let handle NativeImageHandle
  private var pixels * uint8
  internal let Width int32
  internal let Height int32
  internal prop Pointer * uint8 { get -> pixels }
  internal prop Pixels Span[uint8] {
    get -> Span[uint8](pixels, pixels == nil ? 0 : Width * Height * 4)
  }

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
