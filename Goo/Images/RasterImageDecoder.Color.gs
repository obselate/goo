package Goo

import System
import System.Threading

internal unsafe partial class RasterImageDecoder {
  shared {
    internal func DecodeColorManaged(bytes ReadOnlyMemory[uint8], limits ImageDecodeLimits,
      token CancellationToken) ImageSource {
        token.ThrowIfCancellationRequested()
        return DecodePixels(bytes.Span, RasterDecodeBounds{Limits: limits}, token, true)
      }

    private func IsIccSignature(bytes ReadOnlySpan[uint8]) bool ->
    bytes[0] == 73 && bytes[1] == 67 && bytes[2] == 67 && bytes[3] == 95
    && bytes[4] == 80 && bytes[5] == 82 && bytes[6] == 79 && bytes[7] == 70
    && bytes[8] == 73 && bytes[9] == 76 && bytes[10] == 69 && bytes[11] == 0
  }
}
