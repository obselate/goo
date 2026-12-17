package Goo

import Microsoft.Win32.SafeHandles
import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.InteropServices
import System.Text
import System.Threading

internal sealed class HarfBuzzBufferHandle : SafeHandle {
  internal init(handle nint) : base(nint(0), true) { SetHandle(handle) }
  public override prop IsInvalid bool { get -> handle == nint(0) }

  protected override func ReleaseHandle() bool {
    if handle != nint(0) {
      hb_buffer_destroy(handle)
      SetHandle(nint(0))
    }
    return true
  }
}

internal unsafe sealed class VulkanTextFont : IDisposable, VulkanTextProvider, IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  const MaxTextUnits int32 = 1048576
  internal const MaxFontBytes int32 = 536870912
  const MaxBitmapBytes int64 = 67108864L
  const MaxVariations int32 = 16
  const MaxFeatures int32 = 32
  const MaxLangUnits int32 = 64
  const MaxLangCache int32 = 4096
  const DisposedFlag int32 = 1 << 30
  const ActiveOpMask int32 = (1 << 30) - 1

  private let fontBytes FontData
  private var fontRetained bool
  private var hbBlob nint
  private var hbFace nint
  private var hbFont nint
  private var hbDesignFont nint
  private var hbBitmapFont nint
  private var hbDraw nint
  private var hbPaint nint
  private var hbScale int32
  private var hinting VulkanTextHinting?
  private let variations ([]VulkanTextVariation)?
  private let encodeGate object = Object()
  private let disposeGate object = Object()
  private let subFontGate object = Object()
  private var opState int32
  private let threadSubFont ThreadLocal[nint] = ThreadLocal[nint]()
  private let subFonts List[nint] = List[nint]()
  private var hasColorPaint bool
  private var hasColorLayers bool
  private var hasColorBitmaps bool
  private var hasColorSvg bool
  private var disposed bool
  private let profileName string?

  public prop ProviderId int32 { get; private set }
  public prop Metrics VulkanHarfBuzzMetrics { get; private set }
  internal prop ByteSize int64 { get -> int64(fontBytes.Length) }
  internal prop HeapByteSize int64 { get -> fontBytes.Path == nil ? ByteSize : 0L }
  internal prop FaceIndex uint32 { get; private set }
  internal prop FaceCount uint32 { get; private set }
  public prop OutlineHintingAvailable bool {
    get -> !hasColorPaint && !hasColorLayers && !hasColorBitmaps
  }

  shared {
    private let langCache ConcurrentDictionary[string, nint] =
      ConcurrentDictionary[string, nint](StringComparer.Ordinal)
    @ThreadStatic
    private var pooledBuf HarfBuzzBufferHandle?

    private func ResolveLanguage(lang string) nint {
      if langCache.TryGetValue(lang, out var cached) { return cached }
      let utf8 = Encoding.UTF8.GetBytes(lang)
      var h = nint(0)
      if utf8.Length != 0 {
        fixed p *uint8 = utf8 { h = hb_language_from_string(nint(p), utf8.Length) }
      }
      if h != nint(0) && langCache.Count < MaxLangCache { langCache.TryAdd(lang, h) }
      return h
    }

    private func BorrowShapeBuffer() nint {
      let cur = pooledBuf
      if cur == nil || cur.IsInvalid || cur.IsClosed {
        let raw = hb_buffer_create()
        if raw == nint(0) { return nint(0) }
        pooledBuf = HarfBuzzBufferHandle(raw)
        return raw
      }
      let raw = cur.DangerousGetHandle()
      hb_buffer_clear_contents(raw)
      return raw
    }

    private func CreateBlobForFace(
      bytes FontData, faceIdx uint32, out blob nint, out retained bool) uint32 {
      blob = nint(0)
      retained = false
      bytes.DangerousAddRef(ref retained)
      blob = hb_blob_create(bytes.DangerousGetHandle(), uint32(bytes.Length), 1u, nint(0), nint(0))
      if blob == nint(0) { throw InvalidOperationException("hb_blob_create failed") }
      let count = hb_face_count(blob)
      if count == 0u || faceIdx >= count { throw ArgumentOutOfRangeException("faceIndex") }
      return count
    }

    internal func ValidateFace(bytes FontData, selectedFaceIndex uint32) uint32 {
      var blob = nint(0)
      var retained = false
      try { return CreateBlobForFace(bytes, selectedFaceIndex, out blob, out retained) }
      finally {
        if blob != nint(0) { hb_blob_destroy(blob) }
        if retained { bytes.DangerousRelease() }
      }
    }
  }

  internal init(
    bytes FontData, pixelHeight uint32, selectedFaceIndex uint32,
    selectedVariations ([]VulkanTextVariation)?, family string? = nil, systemWeight int32? = nil) {
    profileName = family
    ProviderId = VulkanTextProviderIds.Next()
    let rec = FrameRecorder.Current
    let start = rec != nil ? Stopwatch.GetTimestamp() : 0L
    if bytes.Length == 0 { throw ArgumentException("Font bytes are empty", "bytes") }
    if bytes.Length > MaxFontBytes { throw ArgumentOutOfRangeException("bytes") }
    if pixelHeight == 0u || pixelHeight > 33554431u { throw ArgumentOutOfRangeException("pixelHeight") }
    fontBytes = bytes
    FaceIndex = selectedFaceIndex
    variations = CopyVariations(selectedVariations)
    try {
      FaceCount = CreateBlobForFace(fontBytes, selectedFaceIndex, out hbBlob, out fontRetained)
      hbFace = hb_face_create(hbBlob, selectedFaceIndex)
      if hbFace == nint(0) { throw InvalidOperationException("hb_face_create failed") }
      hasColorPaint = hb_ot_color_has_paint(hbFace) != 0u
      hasColorLayers = hb_ot_color_has_layers(hbFace) != 0u
      hasColorBitmaps = hb_ot_color_has_png(hbFace) != 0u
      hasColorSvg = hb_ot_color_has_svg(hbFace) != 0u
      let upem = hb_face_get_upem(hbFace)
      if upem == 0u || upem > uint32(Int32.MaxValue) {
        throw InvalidOperationException("HarfBuzz face UPEM is invalid")
      }
      hbFont = CreateConfiguredFont(int32(pixelHeight * 64u), systemWeight)
      if hbFont == nint(0) { throw InvalidOperationException("hb_font_create failed") }
      hb_font_make_immutable(hbFont)
      hbScale = int32(upem)
      hbDesignFont = CreateConfiguredFont(hbScale, systemWeight)
      if hbDesignFont == nint(0) { throw InvalidOperationException("hb_font_create design font failed") }
      var ext = VulkanHarfBuzzFontExtents{}
      hb_font_get_extents_for_direction(hbDesignFont, 4u, ref ext)
      Metrics = VulkanHarfBuzzMetrics{
        UnitsPerEm: upem, GlyphCount: hb_face_get_glyph_count(hbFace), Scale: hbScale,
        Ascender: ext.ascender, Descender: ext.descender, LineGap: ext.lineGap,
      }
      if let cur = rec {
        Profile(cur, false)
        cur.ResourceDuration(FrameResourceKind.FontFace, cur.ManagedResource(this), "font.face.create", start)
      }
    } catch (_ Exception) {
      rec?.ResourceDuration(FrameResourceKind.FontFace, 0uL, "font.face.create", start, result: -1)
      Dispose()
      rethrow
    }
  }

  private func CreateConfiguredFont(scale int32, systemWeight int32?) nint {
    let font = hb_font_create(hbFace)
    if font == nint(0) { return nint(0) }
    hb_font_set_scale(font, scale, scale)
    hb_ot_font_set_funcs(font)
    ApplyVariations(font, variations, systemWeight)
    return font
  }

  internal func Profile(recorder FrameRecorder, baseline bool) uint64 {
    let bId = recorder.ManagedResource(fontBytes, out var firstB)
    if firstB {
      recorder.Resource(FrameResourceKind.Font, bId, VulkanDiagnosticEventIds.ResourceCreate,
        fontBytes.Path == nil ? "font.bytes" : "font.mapping",
        name: fontBytes.Path ?? profileName, bytes: uint64(fontBytes.Length), baseline: true)
    }
    let id = recorder.ManagedResource(this, out var first)
    if first || !baseline {
      recorder.Resource(FrameResourceKind.FontFace, id, VulkanDiagnosticEventIds.ResourceCreate,
        "font.face", name: profileName, parent: bId, baseline: baseline)
    }
    return id
  }

  private func TryAcquireShapeFont(out subFont nint) bool {
    subFont = nint(0)
    while true {
      let s = Volatile.Read(in opState)
      if (s & DisposedFlag) != 0 { return false }
      if Interlocked.CompareExchange(ref opState, s + 1, s) == s { break }
    }
    var cur = threadSubFont.Value
    if cur == nint(0) {
      lock (subFontGate) {
        if (Volatile.Read(in opState) & DisposedFlag) == 0 && hbFont != nint(0) {
          cur = threadSubFont.Value
          if cur == nint(0) {
            cur = hb_font_create_sub_font(hbFont)
            if cur != nint(0) {
              subFonts.Add(cur)
              threadSubFont.Value = cur
            }
          }
        }
      }
      if cur == nint(0) {
        Interlocked.Decrement(ref opState)
        return false
      }
    }
    subFont = cur
    return true
  }

  public func TryGetNominalGlyph(codepoint uint32, out glyphId uint32) bool {
    glyphId = 0u
    if !TryAcquireShapeFont(out var sub) { return false }
    try {
      var g = 0u
      if hb_font_get_nominal_glyph(sub, codepoint, ref g) != 0u && g != 0u {
        glyphId = g
        return true
      }
      return false
    } finally { Interlocked.Decrement(ref opState) }
  }

  public func ShapeInto(
    text string, options VulkanTextShapingOptions,
    workspace VulkanTextShapingWorkspace) VulkanTextProviderResult ->
    text == nil || workspace == nil ? Res(VulkanTextProviderAbi.InvalidArgument)
      : ShapeInto(text, 0, text.Length, options, workspace)

  public func ShapeInto(
    text string, itemOffset int32, itemLength int32,
    options VulkanTextShapingOptions, workspace VulkanTextShapingWorkspace) VulkanTextProviderResult {
    if text == nil || workspace == nil || itemOffset < 0 || itemLength < 0
      || itemOffset > text.Length - itemLength || itemLength > MaxTextUnits {
      return Res(VulkanTextProviderAbi.InvalidArgument)
    }
    if !TryAcquireShapeFont(out var sub) { return Res(VulkanTextProviderAbi.Disposed) }
    try {
      workspace.Reset()
      if !IsValidShapingOptions(options) { return Res(VulkanTextProviderAbi.InvalidArgument) }
      let buf = BorrowShapeBuffer()
      if buf == nint(0) { return Res(VulkanTextProviderAbi.NativeFailure) }
      try {
        fixed tp *char = text {
          hb_buffer_add_utf16(buf, nint(tp), text.Length, uint32(itemOffset), itemLength)
        }
        if options.Direction != 0u { hb_buffer_set_direction(buf, options.Direction) }
        if options.Script != 0u { hb_buffer_set_script(buf, options.Script) }
        if let lang = options.Language && lang.Length != 0 {
          let hbLang = ResolveLanguage(lang)
          if hbLang != nint(0) { hb_buffer_set_language(buf, hbLang) }
        }
        hb_buffer_set_cluster_level(buf, options.ClusterLevel)
        hb_buffer_set_flags(buf, options.Flags)
        hb_buffer_guess_segment_properties(buf)
        var shaped = 0u
        if let feats = options.Features && feats.Length != 0 {
          fixed fp *VulkanTextFeature = feats {
            shaped = hb_shape_full(sub, buf, nint(fp), uint32(feats.Length), nint(0))
          }
        } else { shaped = hb_shape_full(sub, buf, nint(0), 0u, nint(0)) }
        if shaped == 0u { return Res(VulkanTextProviderAbi.NativeFailure) }
        let len = hb_buffer_get_length(buf)
        if len > uint32(Int32.MaxValue) { return Res(VulkanTextProviderAbi.OutputUnavailable) }
        if len > uint32(workspace.GlyphCapacity) {
          return Res(VulkanTextProviderAbi.CapacityExceeded, 0, int32(len))
        }
        if len != 0u {
          var iLen = len
          var pLen = len
          let infos = hb_buffer_get_glyph_infos(buf, ref iLen)
          let poss = hb_buffer_get_glyph_positions(buf, ref pLen)
          if infos == nil || poss == nil || iLen != len || pLen != len {
            return Res(VulkanTextProviderAbi.OutputUnavailable)
          }
          let baseC = uint32(itemOffset)
          for i in 0 ... int32(len) {
            let info = infos[i]
            let pos = poss[i]
            workspace.GlyphBuffer[i] = VulkanTextGlyph{
              GlyphId: info.codepoint,
              Cluster: info.cluster >= baseC ? info.cluster - baseC : 0u,
              XAdvance: pos.xAdvance, YAdvance: pos.yAdvance,
              XOffset: pos.xOffset, YOffset: pos.yOffset, Flags: info.mask & 3u,
            }
          }
        }
        workspace.SetGlyphCount(int32(len))
        return Res(VulkanTextProviderAbi.Success, int32(len), int32(len))
      } finally { hb_buffer_clear_contents(buf) }
    } catch (_ Exception) { return Res(VulkanTextProviderAbi.NativeFailure) }
    finally { Interlocked.Decrement(ref opState) }
  }

  public func EncodeGlyphInto(
    glyphId uint32, workspace VulkanTextProviderWorkspace, ppem int32) VulkanTextProviderResult ->
    EncodeCore(glyphId, workspace, ppem, 0u, false)

  public func EncodePaintGlyphInto(
    glyphId uint32, paletteIndex uint32, workspace VulkanTextProviderWorkspace) VulkanTextProviderResult ->
    EncodeCore(glyphId, workspace, 0, paletteIndex, true)

  private func EncodeCore(
    gid uint32, ws VulkanTextProviderWorkspace, ppem int32, pal uint32, isPaint bool) VulkanTextProviderResult {
    lock (encodeGate) {
      if disposed { return Res(VulkanTextProviderAbi.Disposed) }
      if ws == nil { return Res(VulkanTextProviderAbi.InvalidArgument) }
      ws.Reset()
      try {
        var ext = VulkanTextGlyphExtents{}
        var blob nint
        if isPaint {
          if hbPaint == nint(0) {
            hbPaint = hb_gpu_paint_create_or_fail()
            if hbPaint == nint(0) { return Res(VulkanTextProviderAbi.NativeFailure) }
          }
          hb_gpu_paint_set_scale(hbPaint, hbScale, hbScale)
          hb_gpu_paint_set_palette(hbPaint, pal)
          if hb_gpu_paint_glyph_or_fail(hbPaint, hbDesignFont, gid) == 0u {
            return Res(VulkanTextProviderAbi.NativeFailure)
          }
          blob = hb_gpu_paint_encode(hbPaint, ref ext)
        } else {
          if hbDraw == nint(0) {
            hbDraw = hb_gpu_draw_create_or_fail()
            if hbDraw == nint(0) { return Res(VulkanTextProviderAbi.NativeFailure) }
          }
          hb_gpu_draw_set_scale(hbDraw, hbScale, hbScale)
          let drawn = if ppem > 0 && OutlineHintingAvailable {
            let f = hinting ?? VulkanTextHinting(hbDesignFont, hbScale)
            hinting = f
            f.Draw(hbDesignFont, gid, hbDraw, ppem) || hb_gpu_draw_glyph_or_fail(hbDraw, hbDesignFont, gid) != 0u
          } else { hb_gpu_draw_glyph_or_fail(hbDraw, hbDesignFont, gid) != 0u }
          if !drawn {
            if !hasColorBitmaps { return Res(VulkanTextProviderAbi.NativeFailure) }
            hb_gpu_draw_clear(hbDraw)
            if hb_font_get_glyph_extents(hbDesignFont, gid, ref ext) != 0u
              && ext.Width != 0 && ext.Height != 0 {
              var st = VulkanHarfBuzzDrawState{}
              hb_draw_rectangle(hb_gpu_draw_get_funcs(hbDraw), hbDraw, ref st,
                float32(ext.XBearing), float32(ext.YBearing),
                float32(ext.Width), float32(ext.Height), float32(hbScale) / 16.0F)
            }
          }
          blob = hb_gpu_draw_encode(hbDraw, ref ext)
        }
        if blob == nint(0) { return Res(VulkanTextProviderAbi.NativeFailure) }
        try {
          var len = 0u
          let data = hb_blob_get_data(blob, ref len)
          if (isPaint && (len == 0u || data == nint(0))) || len > uint32(Int32.MaxValue) {
            return Res(VulkanTextProviderAbi.OutputUnavailable)
          }
          if len > uint32(ws.ByteCapacity) {
            ws.SetRequiredByteCount(int32(len))
            return Res(VulkanTextProviderAbi.CapacityExceeded, 0, int32(len))
          }
          if len != 0u && data == nint(0) { return Res(VulkanTextProviderAbi.OutputUnavailable) }
          if len != 0u { Marshal.Copy(data, ws.ByteBuffer, 0, int32(len)) }
          ws.SetEncoding(int32(len), ext, hbScale, pal)
          return Res(VulkanTextProviderAbi.Success, int32(len), int32(len))
        } finally {
          if isPaint { hb_gpu_paint_recycle_blob(hbPaint, blob) }
          else { hb_gpu_draw_recycle_blob(hbDraw, blob) }
        }
      } catch (_ Exception) { return Res(VulkanTextProviderAbi.NativeFailure) }
    }
  }

  private func WithEncodeLock[T any](fn Func[T]) T {
    lock (encodeGate) {
      ObjectDisposedException.ThrowIf(disposed, "VulkanTextFont")
      return fn()
    }
  }

  public func HasColorPaint() bool -> WithEncodeLock(() -> hasColorPaint)
  public func HasColorLayers() bool -> WithEncodeLock(() -> hasColorLayers)
  public func HasColorBitmaps() bool -> WithEncodeLock(() -> hasColorBitmaps)
  public func HasColorSvg() bool -> WithEncodeLock(() -> hasColorSvg)

  public func GlyphHasColorPaint(glyphId uint32) bool ->
    WithEncodeLock(() -> hb_ot_color_glyph_has_paint(hbFace, glyphId) != 0u)

  public func GlyphHasColorLayers(glyphId uint32) bool ->
    WithEncodeLock(() -> {
      var n = 0u
      return hb_ot_color_glyph_get_layers(hbFace, glyphId, 0u, ref n, nint(0)) != 0u || n != 0u
    })

  public func TryDecodeColorBitmapGlyph(
    glyphId uint32, ppem int32, out width int32, out height int32,
    out rgba ([]uint8)?, out extents VulkanTextGlyphExtents, out scale int32) bool {
    width = 0
    height = 0
    rgba = nil
    extents = VulkanTextGlyphExtents{}
    scale = hbScale
    lock (encodeGate) {
      if disposed || !hasColorBitmaps { return false }
      try {
        if hbBitmapFont == nint(0) {
          hbBitmapFont = CreateConfiguredFont(hbScale, nil)
          if hbBitmapFont == nint(0) { return false }
        }
        let ep = ppem > 0 ? uint32(ppem) : 128u
        hb_font_set_scale(hbBitmapFont, hbScale, hbScale)
        hb_font_set_ppem(hbBitmapFont, ep, ep)
        let blob = hb_ot_color_glyph_reference_png(hbBitmapFont, glyphId)
        if blob == nint(0) { return false }
        try {
          var len = 0u
          let ptr = hb_blob_get_data(blob, ref len)
          if ptr == nint(0) || len == 0u || len > uint32(Int32.MaxValue) { return false }
          using let dec = NativeImage.Decode(ReadOnlySpan[uint8](*void(ptr), int32(len)))
          let w = dec.Width
          let h = dec.Height
          let total = int64(w) * int64(h) * 4L
          if w <= 0 || h <= 0 || total <= 0L || total > MaxBitmapBytes { return false }
          let premul = VulkanColorGlyphAtlas.PremultiplyRgbaSpan(dec.Pixels, w, h)
          var gExt = VulkanTextGlyphExtents{}
          if hb_font_get_glyph_extents(hbBitmapFont, glyphId, ref gExt) == 0u
            || gExt.Width <= 0 || gExt.Height >= 0 {
            let asc = Metrics.Ascender > 0 ? Metrics.Ascender : hbScale
            let span = Metrics.Ascender - Metrics.Descender
            gExt = VulkanTextGlyphExtents{
              YBearing: asc, Width: hbScale, Height: -(span > 0 ? span : hbScale),
            }
          }
          width = w
          height = h
          rgba = premul
          extents = gExt
          scale = hbScale
          return true
        } finally { hb_blob_destroy(blob) }
      } catch (_ Exception) {
        width = 0
        height = 0
        rgba = nil
        return false
      }
    }
  }

  private func FreeHandle(ref h nint, destroy Action[nint]) {
    if h != nint(0) {
      destroy(h)
      h = nint(0)
    }
  }

  public func Dispose() {
    lock (disposeGate) {
      if (Volatile.Read(in opState) & DisposedFlag) != 0 { return }
      Interlocked.Or(ref opState, DisposedFlag)
      var spin = SpinWait()
      while (Volatile.Read(in opState) & ActiveOpMask) != 0 { spin.SpinOnce() }
      lock (encodeGate) {
        if disposed { return }
        disposed = true
        hinting?.Dispose()
        hinting = nil
        lock (subFontGate) {
          for sub in subFonts { if sub != nint(0) { hb_font_destroy(sub) } }
          subFonts.Clear()
        }
        threadSubFont.Dispose()
        FreeHandle(ref hbDraw, (h) -> { hb_gpu_draw_destroy(h) })
        FreeHandle(ref hbPaint, (h) -> { hb_gpu_paint_destroy(h) })
        FreeHandle(ref hbFont, (h) -> { hb_font_destroy(h) })
        FreeHandle(ref hbDesignFont, (h) -> { hb_font_destroy(h) })
        FreeHandle(ref hbBitmapFont, (h) -> { hb_font_destroy(h) })
        if hbFace != nint(0) {
          hb_face_destroy(hbFace)
          if let rec = FrameRecorder.Current {
            rec.Resource(FrameResourceKind.FontFace, Profile(rec, true),
              VulkanDiagnosticEventIds.ResourceEvict, "font.face.release")
            rec.ReleaseManagedResource(this)
          }
          hbFace = nint(0)
        }
        FreeHandle(ref hbBlob, (h) -> { hb_blob_destroy(h) })
        if fontRetained {
          fontBytes.DangerousRelease()
          fontRetained = false
        }
      }
    }
  }

  private func CopyVariations(values ([]VulkanTextVariation)?) ([]VulkanTextVariation)? {
    if values == nil || values.Length == 0 { return nil }
    if values.Length > MaxVariations { throw ArgumentOutOfRangeException("variations") }
    let copy = [values.Length]VulkanTextVariation
    for i in 0 ... values.Length {
      let v = values[i]
      if v.Tag == 0u || !Single.IsFinite(v.Value) {
        throw ArgumentException("Variation records are invalid", "variations")
      }
      copy[i] = v
    }
    return copy
  }

  private func ApplyVariations(font nint, values ([]VulkanTextVariation)?, weight int32?) {
    let wght = VulkanTextTag("wght")
    if values == nil || values.Length == 0 {
      if let w = weight {
        var v = VulkanTextVariation{ Tag: wght, Value: float32(w) }
        hb_font_set_variations(font, nint(&v), 1u)
      }
      return
    }
    var eff = values
    if let w = weight {
      var has = false
      for v in values { if v.Tag == wght { has = true } }
      if !has {
        let merged = [values.Length + 1]VulkanTextVariation
        Array.Copy(values, merged, values.Length)
        merged[values.Length] = VulkanTextVariation{ Tag: wght, Value: float32(w) }
        eff = merged
      }
    }
    fixed p *VulkanTextVariation = eff { hb_font_set_variations(font, nint(p), uint32(eff.Length)) }
  }

  private func IsValidShapingOptions(o VulkanTextShapingOptions) bool {
    if (o.Direction != 0u && (o.Direction < 4u || o.Direction > 7u))
      || (o.Language != nil && o.Language!!.Length > MaxLangUnits)
      || o.ClusterLevel > 3u || (o.Flags & 0xFFFFFF00u) != 0u { return false }
    guard let feats = o.Features else { return true }
    if feats.Length > MaxFeatures { return false }
    for f in feats { if f.Tag == 0u || f.Start > f.End { return false } }
    return true
  }

  private func Res(status uint32, count int32 = 0, req int32 = 0) VulkanTextProviderResult ->
    VulkanTextProviderResult{ Status: status, Count: count, Required: req }
}

internal func VulkanTextTag(value string) uint32 {
  if value == nil || value.Length != 4 {
    throw ArgumentException("OpenType tags must contain four characters", "value")
  }
  let b = Encoding.ASCII.GetBytes(value)
  return (uint32(b[0]) << 24) | (uint32(b[1]) << 16) | (uint32(b[2]) << 8) | uint32(b[3])
}
