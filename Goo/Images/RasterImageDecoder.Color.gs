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

    private let jpegIccSignature []uint8 = []uint8{
      uint8('I'), uint8('C'), uint8('C'), uint8('_'), uint8('P'), uint8('R'),
      uint8('O'), uint8('F'), uint8('I'), uint8('L'), uint8('E'), 0
    }

    private func IsIccSignature(bytes ReadOnlySpan[uint8]) bool ->
      bytes.SequenceEqual(jpegIccSignature)
  }
}
