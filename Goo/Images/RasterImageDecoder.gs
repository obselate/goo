package Goo

import System
import System.Buffers
import System.Buffers.Binary
import System.Diagnostics
import System.IO
import System.IO.Compression
import System.Runtime.InteropServices
import System.Threading

internal data struct RasterDecodeBounds(Options ImageDecodeOptions, MaxWidth int32 = 0, MaxHeight int32 = 0)

internal unsafe shared class RasterImageDecoder {
  internal let PngSig []uint8 = []uint8{137, 80, 78, 71, 13, 10, 26, 10}
  private let exifMagic []uint8 = []uint8{69, 120, 105, 102, 0, 0}
  private let iccSig []uint8 = []uint8{73, 67, 67, 95, 80, 82, 79, 70, 73, 76, 69, 0}
  private let passes []int32 = []int32{
    0, 0, 1, 1, 0, 0, 8, 8, 4, 0, 8, 8, 0, 4, 4, 8, 2, 0, 4, 4, 0, 2, 2, 4, 1, 0, 2, 2, 0, 1, 1, 2
  }
  private let crcTable []uint32 = [256]uint32

  init {
    for i in 0 ... 256 {
      var c = uint32(i)
      for _ in 0 ... 8 { c = (c >> 1) ^ ((c & 1u) != 0u ? 0xEDB88320u : 0u) }
      crcTable[i] = c
    }
  }

  private func need(ok bool, msg string) { if !ok { throw InvalidDataException(msg) } }
  private func unsup(ok bool, msg string) { if !ok { throw NotSupportedException(msg) } }
  internal func U16(b ReadOnlySpan[uint8], o int32, le bool = false) int32 -> int32(
    le ? BinaryPrimitives.ReadUInt16LittleEndian(b.Slice(o, 2))
      : BinaryPrimitives.ReadUInt16BigEndian(b.Slice(o, 2)))
  internal func U32(b ReadOnlySpan[uint8], o int32, le bool = false) uint32 ->
    le ? BinaryPrimitives.ReadUInt32LittleEndian(b.Slice(o, 4))
      : BinaryPrimitives.ReadUInt32BigEndian(b.Slice(o, 4))

  private func recFinish(rec FrameRecorder, op string, start int64, img ImageSource?,
    bytes uint64, path string?, token CancellationToken) {
    guard let src = img else {
      rec.ResourceDuration(FrameResourceKind.ImageSource, 0uL, op, start,
        result: token.IsCancellationRequested ? -2 : -1)
      return
    }
    if !Object.ReferenceEquals(FrameRecorder.Current, rec) { return }
    let (end, id) = (Stopwatch.GetTimestamp(), src.ProfileIdentity(rec))
    if let p = path {
      let n = Path.GetFileName(p)
      rec.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Metadata, Ticks: end - rec.Origin, ResourceId: id,
        ResourceKind: int32(FrameResourceKind.ImageSource),
        Name: n.Length > 128 ? n[.. 128] : n, Source: "resource.name"
      })
    }
    rec.ResourceDuration(FrameResourceKind.ImageSource, id, op, start, bytes: bytes, end: end)
  }

  internal func Load(path string, options ImageDecodeOptions, token CancellationToken) ImageSource {
    let (rec, start) = (FrameRecorder.Current, Stopwatch.GetTimestamp())
    var res ImageSource?
    try {
      using let f = File.OpenRead(path)
      res = Load(f, options, token)
      return res
    } finally { if let r = rec { recFinish(r, "image.load", start, res, 0uL, path, token) } }
  }

  internal func LoadThumbnail(stream Stream, maxWidth int32, maxHeight int32,
    options ImageDecodeOptions, token CancellationToken) ImageSource ->
    Load(stream, RasterDecodeBounds(options, maxWidth, maxHeight), token)

  internal func Load(stream Stream, options ImageDecodeOptions, token CancellationToken) ImageSource ->
    Load(stream, boundsOf(options), token)

  internal func Decode(bytes ReadOnlyMemory[uint8], options ImageDecodeOptions,
    token CancellationToken) ImageSource -> decodeCore(bytes.Span, boundsOf(options), token)

  internal func DecodeIconPng(bytes []uint8) NativeImage ->
    DecodeRaw(bytes, RasterDecodeBounds(ImageDecodeOptions.Default), CancellationToken.None, true)

  internal func DecodeRaw(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds, token CancellationToken,
    pngOnly bool) NativeImage {
    let _ = scanFormat(bytes, bounds, false, pngOnly, token)
    return decodeNative(bytes, bounds, token)
  }

  private func boundsOf(o ImageDecodeOptions) RasterDecodeBounds ->
    RasterDecodeBounds(o, o.TargetWidth ?? 0, o.TargetHeight ?? 0)

  private func encLimit(o ImageDecodeOptions) ImageLimitException ->
    ImageLimitException("Encoded image exceeds ${o.MaxEncodedBytes} bytes", 0, 0)

  private func Load(stream Stream, bounds RasterDecodeBounds, token CancellationToken) ImageSource {
    token.ThrowIfCancellationRequested()
    var enc PooledByteBuffer
    try { enc = BoundedInput.ReadAll(stream, bounds.Options.MaxEncodedBytes, "Encoded image", token) }
    catch (_ InvalidDataException) { throw encLimit(bounds.Options) }
    using let ret = enc
    return decodeCore(ReadOnlySpan[uint8](enc.Buffer, 0, enc.Length), bounds, token)
  }

  private func decodeCore(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds,
    token CancellationToken) ImageSource {
    token.ThrowIfCancellationRequested()
    let (rec, start) = (FrameRecorder.Current, Stopwatch.GetTimestamp())
    var res ImageSource?
    try {
      res = decodePixels(bytes, bounds, token)
      return res
    } finally {
      if let r = rec { recFinish(r, "image.decode", start, res, uint64(bytes.Length), nil, token) }
    }
  }

  private func scanFormat(b ReadOnlySpan[uint8], bounds RasterDecodeBounds, readIcc bool,
    pngOnly bool, token CancellationToken) (int32, ([]uint8)?, bool, RasterDecodeBounds) {
    token.ThrowIfCancellationRequested()
    if b.Length > bounds.Options.MaxEncodedBytes { throw encLimit(bounds.Options) }
    if pngOnly || (b.Length >= 8 && b[0] == 137 && b[1] == 80) {
      let (o, p, g) = scanPng(b, bounds, readIcc, pngOnly, token)
      return (o, p, g, pngOnly ? bounds : orientBounds(bounds, o))
    }
    need(b.Length >= 8, "Truncated header")
    if b[0] == 0xFF && b[1] == 0xD8 {
      let (o, p, g) = scanJpeg(b, bounds, readIcc, token)
      return (o, p, g, orientBounds(bounds, o))
    }
    if b[0] == 71 && b[1] == 73 && b[2] == 70 && b[3] == 56 && b[4] is (55 or 57) && b[5] == 97 {
      validateGif(b, bounds, token)
      return (1, nil, false, bounds)
    }
    if b.Length >= 12 && U32(b, 0) == 0x52494646u && U32(b, 8) == 0x57454250u {
      need(goo_image_get_info(ref MemoryMarshal.GetReference[uint8](b), b.Length, out var w, out var h) != 0,
        "Invalid WebP")
      validateSide(w, h, bounds.Options)
      let (o, p) = readWebpMeta(b, readIcc, token)
      let ob = orientBounds(bounds, o)
      validateDims(w, h, ob)
      return (o, p, false, ob)
    }
    throw NotSupportedException("Only PNG, JPEG, GIF, and WebP are supported")
  }

  private func decodePixels(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds,
    token CancellationToken) ImageSource {
    let (orient, profile, gray, tb) = scanFormat(bytes, bounds, bounds.Options.ColorManaged, false, token)
    using let owned = decodeNative(bytes, tb, token)
    let px = owned.Pixels
    if let color = profile {
      try { ImageColorProfile.Convert(color, gray, px, token) }
      catch (_ NotSupportedException) { if bounds.Options.StrictColorProfile { rethrow } }
    }
    premultiply(px, token)
    let (sw, sh) = (owned.Width, owned.Height)
    let (w, h) = thumbSize(sw, sh, tb)
    let outPx = if w != sw || h != sh { Resample(px, sw, sh, w, h, orient, token) }
      else if orient == 1 { px.ToArray() } else { orientPixels(sw, sh, px, orient, token) }
    token.ThrowIfCancellationRequested()
    return ImageSource.Adopt(orient >= 5 ? h : w, orient >= 5 ? w : h, outPx)
  }

  private func decodeNative(bytes ReadOnlySpan[uint8], bounds RasterDecodeBounds,
    token CancellationToken) NativeImage {
    token.ThrowIfCancellationRequested()
    let img = NativeImage.Decode(bytes)
    try {
      validateDims(img.Width, img.Height, bounds)
      token.ThrowIfCancellationRequested()
      return img
    } catch (_ Exception) {
      img.Dispose()
      rethrow
    }
  }

  private func thumbSize(sw int32, sh int32, b RasterDecodeBounds) (int32, int32) {
    let (mw, mh) = (b.MaxWidth > 0 ? b.MaxWidth : Int32.MaxValue,
      b.MaxHeight > 0 ? b.MaxHeight : Int32.MaxValue)
    if (b.MaxWidth <= 0 && b.MaxHeight <= 0) || (sw <= mw && sh <= mh) { return (sw, sh) }
    return if b.MaxHeight <= 0 || (b.MaxWidth > 0 && int64(sw) * mh > int64(sh) * mw) {
      (mw, int32(Math.Max(1L, (int64(sh) * mw + sw / 2) / sw)))
    } else { (int32(Math.Max(1L, (int64(sw) * mh + sh / 2) / sh)), mh) }
  }

  private func premultiply(px Span[uint8], token CancellationToken) {
    var o = 0
    while o < px.Length {
      if (o & 65535) == 0 { token.ThrowIfCancellationRequested() }
      if o + 16 <= px.Length && (px[o + 3] & px[o + 7] & px[o + 11] & px[o + 15]) == 255 {
        o += 16
        continue
      }
      let a = int32(px[o + 3])
      if a == 0 { px.Slice(o, 3).Clear() }
      else if a != 255 {
        for c in 0 ... 3 {
          let v = int32(px[o + c]) * a + 128
          px[o + c] = uint8((v + (v >> 8)) >> 8)
        }
      }
      o += 4
    }
  }

  internal func Resample(px ReadOnlySpan[uint8], sw int32, sh int32, w int32, h int32,
    orient int32, token CancellationToken) []uint8 {
    let (outBuf, row, sums) = ([w * h * 4]uint8, [w * 4]int32, [w * 4]int64)
    let spans = [w](int32, int32, int32, int32)
    for x in 0 ... w {
      let (l, r) = (int64(x) * sw, int64(x + 1) * sw)
      let (f, e) = (int32(l / w), int32((r - 1L) / w))
      spans[x] = (f * 4, e * 4, int32(Math.Min(r, int64(f + 1) * w) - l),
        e > f ? int32(r - int64(e) * w) : 0)
    }
    let (invArea, step) = (1.0 / (float64(sw) * sh), orientStep(h, orient) * 4)
    var cached = -1
    for y in 0 ... h {
      token.ThrowIfCancellationRequested()
      Array.Clear(sums)
      let (top, bot) = (int64(y) * sh, int64(y + 1) * sh)
      for sy in int32(top / h) ... int32((bot - 1L) / h) + 1 {
        token.ThrowIfCancellationRequested()
        if cached != sy {
          let off = sy * sw * 4
          for x in 0 ... w {
            let (f0, l0, wf, wl) = spans[x]
            let (f, l) = (off + f0, off + l0)
            for c in 0 ... 4 {
              var (mid, s) = (0, f + 4)
              while s < l {
                mid += px[s + c]
                s += 4
              }
              row[x * 4 + c] = mid * w + int32(px[f + c]) * wf + int32(px[l + c]) * wl
            }
          }
          cached = sy
        }
        let wt = Math.Min(bot, int64(sy + 1) * h) - Math.Max(top, int64(sy) * h)
        for ch in 0 ... row.Length { sums[ch] += int64(row[ch]) * wt }
      }
      var dst = orientRow(w, h, y, orient) * 4
      for x in 0 ... w {
        for ch in 0 ... 4 { outBuf[dst + ch] = uint8(Math.Round(float64(sums[x * 4 + ch]) * invArea)) }
        dst += step
      }
    }
    return outBuf
  }

  private func validateSide(w int32, h int32, o ImageDecodeOptions) {
    need(w > 0 && h > 0, "Empty image")
    if w > o.MaxPixelsPerSide || h > o.MaxPixelsPerSide {
      throw ImageLimitException("Image exceeds ${o.MaxPixelsPerSide} px/side", w, h)
    }
    if int64(w) * h * 4 > Int32.MaxValue { throw ImageLimitException("Image exceeds 2 GiB", w, h) }
  }

  private func validateDims(w int32, h int32, b RasterDecodeBounds) {
    validateSide(w, h, b.Options)
    let (kw, kh) = thumbSize(w, h, b)
    if int64(kw) * kh * 4 > b.Options.MaxDecodedBytes {
      throw ImageLimitException("Decoded exceeds ${b.Options.MaxDecodedBytes} bytes", w, h)
    }
  }

  private func orientBounds(b RasterDecodeBounds, o int32) RasterDecodeBounds ->
    RasterDecodeBounds(b.Options, o >= 5 ? b.MaxHeight : b.MaxWidth, o >= 5 ? b.MaxWidth : b.MaxHeight)

  private func applyTiff(tiff ReadOnlySpan[uint8], ref found bool, ref bad bool, ref orient int32) {
    let p = found ? 0 : tiffOrient(tiff)
    found = true
    if p == 0 { bad = true } else { orient = p }
  }

  private func readWebpMeta(b ReadOnlySpan[uint8], readIcc bool, token CancellationToken) (int32, ([]uint8)?) {
    let riffSz = U32(b, 4, true)
    if riffSz < 4u || int64(riffSz) + 8 > b.Length { return (1, nil) }
    let end = 8 + int32(riffSz)
    var (off, orient, found, bad) = (12, 1, false, false)
    var profile ([]uint8)?
    while off + 8 <= end {
      token.ThrowIfCancellationRequested()
      let (kind, sz) = (U32(b, off), U32(b, off + 4, true))
      let stride = 8 + int64(sz) + (int64(sz) & 1L)
      if int64(off) + stride > end { return (1, profile) }
      if kind == 0x45584946u {
        let pay = b.Slice(off + 8, int32(sz))
        applyTiff(pay.StartsWith(exifMagic) ? pay.Slice(6) : pay, ref found, ref bad, ref orient)
      } else if readIcc && kind == 0x49434350u {
        need(profile == nil && sz > 0u && int64(sz) <= ImageColorProfile.MaxProfileBytes, "Invalid WebP ICC")
        profile = b.Slice(off + 8, int32(sz)).ToArray()
      }
      off += int32(stride)
    }
    return (off != end || bad ? 1 : orient, profile)
  }

  private func tiffOrient(b ReadOnlySpan[uint8]) int32 {
    if b.Length < 8 { return 0 }
    let le = b[0] == 73 && b[1] == 73
    if (!le && !(b[0] == 77 && b[1] == 77)) || U16(b, 2, le) != 42 { return 0 }
    let start = U32(b, 4, le)
    if start < 8u || int64(start) + 2 > b.Length { return 0 }
    let count = U16(b, int32(start), le)
    if int64(start) + 6 + int64(count) * 12 > b.Length { return 0 }
    var (orient, found) = (1, false)
    for i in 0 ... count {
      let o = int32(start) + 2 + i * 12
      if U16(b, o, le) != 0x0112 { continue }
      if found || U16(b, o + 2, le) != 3 || U32(b, o + 4, le) != 1u { return 0 }
      found = true
      orient = U16(b, o + 8, le)
      if orient < 1 || orient > 8 { return 0 }
    }
    return orient
  }

  private func orientPixels(w int32, h int32, px ReadOnlySpan[uint8], o int32,
    token CancellationToken) []uint8 {
    let (outBuf, step) = ([px.Length]uint8, orientStep(h, o))
    for y in 0 ... h {
      token.ThrowIfCancellationRequested()
      var dst = orientRow(w, h, y, o)
      for x in 0 ... w {
        px.Slice((y * w + x) * 4, 4).CopyTo(outBuf.AsSpan(dst * 4, 4))
        dst += step
      }
    }
    return outBuf
  }

  private func orientStep(h int32, o int32) int32 ->
    switch o { case 2 or 3: -1 case 5 or 6: h case 7 or 8: -h default: 1 }

  private func orientRow(w int32, h int32, y int32, o int32) int32 -> switch o {
    case 2: y * w + w - 1 case 3: (h - y) * w - 1 case 4: (h - y - 1) * w case 5: y
    case 6: h - y - 1 case 7: w * h - y - 1 case 8: h * (w - 1) + y default: y * w
  }

  private func scanPng(b ReadOnlySpan[uint8], bounds RasterDecodeBounds, readIcc bool,
    pngOnly bool, token CancellationToken) (int32, ([]uint8)?, bool) {
    need(b.Length >= 8, "Truncated header")
    unsup(b.StartsWith(PngSig), "Only PNG images are supported")
    var (dim, idat, color, plte, trns, idats, orient, off) = ((0, 0), (0, 0), 0, 0, 0, 0, 1, 8)
    var (eod, eof, exF, exB, srgb, cicp, exp) = (false, false, false, false, false, false, 0L)
    var combined PooledByteBuffer?
    var profile ([]uint8)?
    try {
      while off < b.Length {
        token.ThrowIfCancellationRequested()
        need(b.Length - off >= 12, "Truncated PNG")
        let size = U32(b, off)
        need(int64(size) + 12 <= b.Length - off, "Truncated PNG")
        let (len, kind, start) = (int32(size), U32(b, off + 4), off + 8)
        need(crc(b, off + 4, len + 4) == U32(b, start + len), "PNG CRC mismatch")
        need(dim.Item1 > 0 || kind == 0x49484452u, "PNG missing IHDR")
        if kind != 0x49444154u && idats > 0 { eod = true }
        switch kind {
          case 0x49484452u {
            need(dim.Item1 == 0 && len == 13, "Invalid IHDR")
            let (rw, rh, d, c, il) = (U32(b, start), U32(b, start + 4),
              int32(b[start + 8]), int32(b[start + 9]), int32(b[start + 12]))
            need(rw > 0u && rh > 0u && rw <= uint32(Int32.MaxValue) && rh <= uint32(Int32.MaxValue), "Bad PNG")
            dim = (int32(rw), int32(rh))
            color = c
            if pngOnly { need(rw <= 1024u && rh <= 1024u, "Icon > 1024 px") }
            else { validateSide(dim.Item1, dim.Item2, bounds.Options) }
            let ch = switch c { case 0 or 3: 1 case 2: 3 case 4: 2 case 6: 4 default: 0 }
            unsup(ch != 0 && (d is (8 or 16) || c is (0 or 3)) && d is (1 or 2 or 4 or 8 or 16)
              && !(c == 3 && d == 16) && b[start + 10] == 0 && b[start + 11] == 0 && il <= 1, "Unsupported PNG")
            for p in (il == 0 ? 0 : 1) ... (il == 0 ? 1 : 8) {
              let pw = (dim.Item1 - passes[p * 4] + passes[p * 4 + 2] - 1) / passes[p * 4 + 2]
              let ph = (dim.Item2 - passes[p * 4 + 1] + passes[p * 4 + 3] - 1) / passes[p * 4 + 3]
              if pw > 0 && ph > 0 { exp += ((int64(pw) * ch * d + 7L) / 8L + 1L) * ph }
            }
          }
          case 0x504C5445u {
            need(idats == 0 && plte == 0 && color is not(0 or 4)
              && len > 0 && len % 3 == 0 && len <= 768, "Invalid PLTE")
            plte = len
          }
          case 0x74524E53u {
            need(idats == 0 && trns == 0 && color is not(4 or 6) && (color != 0 || len == 2)
              && (color != 2 || len == 6) && (color != 3 || (plte > 0 && len > 0 && len <= plte / 3)),
              "Invalid tRNS")
            trns = len
          }
          case 0x49444154u {
            need(!eod && (color != 3 || plte > 0), "Invalid IDAT")
            if idats++ == 0 { idat = (start, len) } else {
              if combined == nil {
                combined = PooledByteBuffer(Math.Max(idat.Item2 + b.Length - off, 256))
                combined.Append(b.Slice(idat.Item1, idat.Item2))
              }
              combined.Append(b.Slice(start, len))
            }
          }
          case 0x49454E44u {
            need(len == 0 && idats > 0 && start + 4 == b.Length, "Invalid IEND")
            eof = true
          }
          case 0x65584966u when !pngOnly { applyTiff(b.Slice(start, len), ref exF, ref exB, ref orient) }
          case 0x69434350u when readIcc {
            let ck = b.Slice(start, len)
            let z = ck.IndexOf(uint8(0))
            need(profile == nil && z >= 1 && z <= 79 && z + 2 < ck.Length && ck[z + 1] == 0, "Invalid iCCP")
            fixed ptr * uint8 = ck.Slice(z + 2) {
              using let inf = ZLibStream(UnmanagedMemoryStream(ptr, int64(ck.Length - z - 2)),
                CompressionMode.Decompress)
              using let ob = BoundedInput.ReadAll(inf, ImageColorProfile.MaxProfileBytes, "ICC", token)
              profile = ReadOnlySpan[uint8](ob.Buffer, 0, ob.Length).ToArray()
            }
          }
          case 0x73524742u when readIcc {
            need(len == 1 && b[start] <= 3, "Invalid sRGB")
            srgb = true
          }
          case 0x63494350u when readIcc {
            need(!cicp, "Duplicate cICP")
            cicp = true
            unsup((len == 4 && b[start] == 1 && b[start + 1] == 13 && b[start + 2] == 0 && b[start + 3] == 1)
              || !bounds.Options.StrictColorProfile, "Unsupported cICP")
          }
          default { unsup((b[off + 4] & 32) != 0, "Unsupported critical chunk") }
        }
        off = start + len + 4
      }
      need(eof && (!readIcc || profile == nil || !srgb), "Invalid PNG")
      if exB { orient = 1 }
      if readIcc && cicp { profile = nil }
      validateDims(dim.Item1, dim.Item2, pngOnly ? bounds : orientBounds(bounds, orient))
      let scratch = ArrayPool[uint8].Shared.Rent(16384)
      try {
        fixed basePtr * uint8 = b {
          using let idatSt = combined != nil ? combined.Stream()
            : UnmanagedMemoryStream(basePtr + idat.Item1, int64(idat.Item2))
          using let zlib = ZLibStream(idatSt, CompressionMode.Decompress)
          var (tot, n) = (0L, 1)
          while n > 0 {
            token.ThrowIfCancellationRequested()
            n = zlib.Read(scratch, 0, scratch.Length)
            tot += n
            need(tot <= exp, "PNG overflow")
          }
          need(tot == exp, "PNG truncated")
        }
      } finally { ArrayPool[uint8].Shared.Return(scratch) }
      return (orient, profile, color is (0 or 4))
    } finally { combined?.Dispose() }
  }

  private func scanJpeg(b ReadOnlySpan[uint8], bounds RasterDecodeBounds, readIcc bool,
    token CancellationToken) (int32, ([]uint8)?, bool) {
    var (off, dim, comps, scans, orient) = (2, (0, 0), 0, 0, 1)
    var (frame, exF, exB, total, frags, iccBytes) = (false, false, false, 0, 0, 0)
    var parts = Array.Empty[(int32, int32)]()
    while off < b.Length {
      token.ThrowIfCancellationRequested()
      need(b[off] == 0xFF, "Invalid JPEG")
      while off < b.Length && b[off] == 0xFF { off++ }
      if off >= b.Length { break }
      let m = int32(b[off++])
      if m == 0xD9 {
        need(frame && scans > 0, "No JPEG scan")
        if exB { orient = 1 }
        validateDims(dim.Item1, dim.Item2, orientBounds(bounds, orient))
        if !readIcc || total == 0 { return (orient, nil, false) }
        need(frags == total, "Missing JPEG ICC")
        unsup(comps != 4 || !bounds.Options.StrictColorProfile, "CMYK ICC unsupported")
        if comps == 4 { return (orient, nil, false) }
        let icc = [iccBytes]uint8
        var dst = 0
        for p in 1 ... total + 1 {
          b.Slice(parts[p].Item1, parts[p].Item2).CopyTo(icc.AsSpan(dst))
          dst += parts[p].Item2
        }
        return (orient, icc, comps == 1)
      }
      need(m != 0xD8 && m != 0 && (m < 0xD0 || m > 0xD7), "Unexpected JPEG marker")
      if m == 0x01 { continue }
      need(b.Length - off >= 2, "Truncated JPEG")
      let sz = U16(b, off)
      need(sz >= 2 && sz <= b.Length - off, "Truncated JPEG")
      if m >= 0xC0 && m <= 0xCF && m is not(0xC4 or 0xC8 or 0xCC) {
        unsup(m is (0xC0 or 0xC1 or 0xC2) && b[off + 2] == 8, "Unsupported SOF")
        need(!frame && sz >= 8, "Invalid SOF")
        dim = (U16(b, off + 5), U16(b, off + 3))
        if bounds.MaxWidth <= 0 { validateDims(dim.Item1, dim.Item2, bounds) }
        else { validateSide(dim.Item1, dim.Item2, bounds.Options) }
        comps = int32(b[off + 7])
        need(comps is (1 or 3 or 4) && sz == 8 + comps * 3, "Invalid JPEG comps")
        frame = true
      } else if m == 0xE1 && sz >= 8 && b.Slice(off + 2, 6).StartsWith(exifMagic) {
        applyTiff(b.Slice(off + 8, sz - 8), ref exF, ref exB, ref orient)
      } else if readIcc && m == 0xE2 && sz >= 16 && b.Slice(off + 2, 12).SequenceEqual(iccSig) {
        let (part, count) = (int32(b[off + 14]), int32(b[off + 15]))
        need(part > 0 && count > 0 && part <= count && (total == 0 || total == count), "Invalid JPEG ICC")
        if total == 0 {
          parts = [count + 1](int32, int32)
          total = count
        }
        need(parts[part].Item1 == 0, "Duplicate JPEG ICC")
        parts[part] = (off + 16, sz - 16)
        iccBytes += sz - 16
        need(iccBytes <= ImageColorProfile.MaxProfileBytes, "ICC exceeds limit")
        frags++
      }
      off += sz
      if m == 0xDA {
        need(frame && sz >= 6 && scans++ < 64, "Invalid JPEG scan")
        while off < b.Length {
          if (off & 65535) == 0 { token.ThrowIfCancellationRequested() }
          if b[off] == 0xFF {
            let start = off
            while off < b.Length && b[off] == 0xFF { off++ }
            if off >= b.Length || (b[off] != 0 && (b[off] < 0xD0 || b[off] > 0xD7)) {
              if off < b.Length { off = start }
              break
            }
          }
          off++
        }
      }
    }
    throw InvalidDataException("JPEG missing EOI")
  }

  private func gifTbl(f uint8) int32 -> (f & 0x80) != 0 ? 3 * (1 << (int32(f & 7) + 1)) : 0

  private func validateGif(b ReadOnlySpan[uint8], bounds RasterDecodeBounds, token CancellationToken) {
    need(b.Length >= 13, "Truncated GIF")
    let (w, h) = (U16(b, 6, true), U16(b, 8, true))
    validateDims(w, h, bounds)
    var (off, frames) = (13 + gifTbl(b[10]), 0)
    while off < b.Length {
      token.ThrowIfCancellationRequested()
      let kind = b[off++]
      if kind == 0x3B {
        need(frames > 0, "GIF has no image")
        return
      }
      if kind == 0x21 {
        need(off < b.Length, "Truncated GIF ext")
        off = skipGifBlocks(b, off + 1, nil, token)
        continue
      }
      need(kind == 0x2C && b.Length - off >= 9, "Invalid GIF frame")
      let (fw, fh) = (U16(b, off + 4, true), U16(b, off + 6, true))
      need(fw > 0 && fh > 0 && U16(b, off, true) + fw <= w && U16(b, off + 2, true) + fh <= h, "GIF OOB")
      off += 9 + gifTbl(b[off + 8])
      need(off < b.Length && b[off] >= 2 && b[off] <= 8, "Invalid GIF LZW")
      let cs = int32(b[off++])
      if frames == 0 {
        using let comp = PooledByteBuffer(b.Length - off)
        off = skipGifBlocks(b, off, comp, token)
        validateGifLzw(ReadOnlySpan[uint8](comp.Buffer, 0, comp.Length), cs, fw * fh, token)
      } else { off = skipGifBlocks(b, off, nil, token) }
      need(++frames <= 1024, "GIF > 1024 frames")
    }
    throw InvalidDataException("GIF missing trailer")
  }

  private func skipGifBlocks(b ReadOnlySpan[uint8], start int32, copy PooledByteBuffer?,
    token CancellationToken) int32 {
    var off = start
    while off < b.Length {
      token.ThrowIfCancellationRequested()
      let n = int32(b[off++])
      if n == 0 { return off }
      need(n <= b.Length - off, "Truncated GIF block")
      copy?.Append(b.Slice(off, n))
      off += n
    }
    throw InvalidDataException("Unterminated GIF blocks")
  }

  private func validateGifLzw(b ReadOnlySpan[uint8], min int32, pixels int32, token CancellationToken) {
    let (lens, clear, end) = ([4096]int32, 1 << min, (1 << min) + 1)
    for i in 0 ... clear { lens[i] = 1 }
    var (next, size, prev, exp, codes, bit, started) = (end + 1, min + 1, 0, 0, 0, 0L, false)
    while bit + size <= int64(b.Length) * 8 {
      if (codes++ & 1023) == 0 { token.ThrowIfCancellationRequested() }
      var code = 0
      for i in 0 ... size { code |= ((int32(b[int32((bit + i) / 8)]) >> int32((bit + i) % 8)) & 1) << i }
      bit += size
      if code == clear {
        next = end + 1
        size = min + 1
        prev = 0
        started = true
        continue
      }
      need(started, "GIF LZW missing clear")
      if code == end {
        need(exp == pixels, "GIF truncated")
        return
      }
      need(code <= next && (code != next || prev != 0), "Invalid GIF LZW")
      let len = code == next ? prev + 1 : lens[code]
      need(len > 0 && len <= pixels - exp, "GIF LZW overflow")
      exp += len
      if prev > 0 && next < 4096 {
        lens[next++] = prev + 1
        if next == (1 << size) && size < 12 { size++ }
      }
      prev = len
    }
    throw InvalidDataException("GIF LZW missing end")
  }

  private func crc(b ReadOnlySpan[uint8], off int32, count int32) uint32 {
    var c = 0xFFFFFFFFu
    for i in off ... off + count { c = CrcUpdate(c, b[i]) }
    return c ^ 0xFFFFFFFFu
  }

  internal func CrcUpdate(crc uint32, v uint8) uint32 ->
    (crc >> 8) ^ crcTable[int32((crc ^ uint32(v)) & 255u)]
}
