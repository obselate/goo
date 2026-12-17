package Goo

import System
import System.Runtime.InteropServices
import System.Threading

internal class VulkanTextProviderIds {
  shared {
    private var next int32
    internal func Next() int32 -> Interlocked.Increment(ref next) - 1
  }
}

internal class VulkanTextProviderAbi {
  shared {
    const Success uint32 = 0u
    const InvalidArgument uint32 = 1u
    const CapacityExceeded uint32 = 2u
    const NativeFailure uint32 = 3u
    const OutputUnavailable uint32 = 4u
    const Disposed uint32 = 5u
  }
}

@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_blob_create(data nint, len uint32, mode uint32, user nint, destroy nint) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_blob_destroy(blob nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal unsafe func hb_blob_get_data(blob nint, ref length uint32) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_face_create(blob nint, index uint32) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_face_count(blob nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_face_destroy(face nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_face_get_glyph_count(face nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_face_get_upem(face nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_create(face nint) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_destroy(font nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal unsafe func hb_font_get_extents_for_direction(
  font nint, direction uint32, ref extents VulkanHarfBuzzFontExtents);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_set_scale(font nint, xScale int32, yScale int32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_get_nominal_glyph(font nint, codepoint uint32, ref glyph uint32) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_create_sub_font(parentFont nint) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_make_immutable(font nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_get_glyph_extents(font nint, glyph uint32, ref ext VulkanTextGlyphExtents) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_rectangle(
  funcs nint, data nint, ref state VulkanHarfBuzzDrawState,
  x float32, y float32, w float32, h float32, sw float32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_set_variations(font nint, variations nint, count uint32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_font_set_funcs(font nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_set_ppem(font nint, xPpem uint32, yPpem uint32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_has_paint(face nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_has_layers(face nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_has_png(face nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_has_svg(face nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_glyph_get_layers(
  face nint, glyph uint32, start uint32, ref count uint32, layers nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_glyph_has_paint(face nint, glyph uint32) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_color_glyph_reference_png(font nint, glyph uint32) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_create() nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_destroy(buffer nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_clear_contents(buffer nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_add_utf16(
  buffer nint, text nint, textLen int32, offset uint32, itemLen int32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_guess_segment_properties(buffer nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_set_direction(buffer nint, direction uint32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_set_script(buffer nint, script uint32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_set_language(buffer nint, language nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_set_cluster_level(buffer nint, level uint32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_set_flags(buffer nint, flags uint32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_language_from_string(language nint, length int32) nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_shape_full(font nint, buf nint, feats nint, count uint32, shapers nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_buffer_get_length(buffer nint) uint32;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal unsafe func hb_buffer_get_glyph_infos(buf nint, ref len uint32) *VulkanHarfBuzzGlyphInfo;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal unsafe func hb_buffer_get_glyph_positions(
  buf nint, ref len uint32) *VulkanHarfBuzzGlyphPosition;

@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_create_or_fail() nint;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_destroy(draw nint);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_glyph_or_fail(draw nint, font nint, glyph uint32) uint32;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_get_funcs(draw nint) nint;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_clear(draw nint);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal unsafe func hb_gpu_draw_encode(draw nint, ref extents VulkanTextGlyphExtents) nint;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_recycle_blob(draw nint, blob nint);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_draw_set_scale(draw nint, xScale int32, yScale int32);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_paint_create_or_fail() nint;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_paint_destroy(paint nint);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_paint_set_palette(paint nint, palette uint32);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_paint_set_scale(paint nint, xScale int32, yScale int32);
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_paint_glyph_or_fail(paint nint, font nint, glyph uint32) uint32;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal unsafe func hb_gpu_paint_encode(paint nint, ref extents VulkanTextGlyphExtents) nint;
@DllImport("goo-harfbuzz-gpu", CallingConvention: CallingConvention.Cdecl)
internal func hb_gpu_paint_recycle_blob(paint nint, blob nint);

@StructLayout(LayoutKind.Explicit, Size: 20)
internal unsafe struct VulkanHarfBuzzGlyphInfo {
  @FieldOffset(0) var codepoint uint32
  @FieldOffset(4) var mask uint32
  @FieldOffset(8) var cluster uint32
}

@StructLayout(LayoutKind.Explicit, Size: 20)
internal unsafe struct VulkanHarfBuzzGlyphPosition {
  @FieldOffset(0) var xAdvance int32
  @FieldOffset(4) var yAdvance int32
  @FieldOffset(8) var xOffset int32
  @FieldOffset(12) var yOffset int32
}

@StructLayout(LayoutKind.Explicit, Size: 48)
internal unsafe struct VulkanHarfBuzzFontExtents {
  @FieldOffset(0) var ascender int32
  @FieldOffset(4) var descender int32
  @FieldOffset(8) var lineGap int32
}

@StructLayout(LayoutKind.Explicit, Size: 48)
internal struct VulkanHarfBuzzDrawState {
  @FieldOffset(0) var PathOpen uint32
}

internal unsafe data struct VulkanTextGlyphExtents {
  var XBearing int32
  var YBearing int32
  var Width int32
  var Height int32
}

internal data struct VulkanHarfBuzzMetrics {
  var UnitsPerEm uint32
  var GlyphCount uint32
  var Scale int32
  var Ascender int32
  var Descender int32
  var LineGap int32
}

internal data struct VulkanTextProviderResult {
  var Status uint32
  var Count int32
  var Required int32
}

internal sealed class VulkanTextProviderWorkspace {
  shared {
    const MaxByteCapacity int32 = 268435456
    internal const MaxGrowableByteCapacity int32 = 16777216
  }

  internal prop ByteBuffer []uint8 { get; private set }
  internal prop ByteCapacity int32 { get -> ByteBuffer.Length }
  internal prop ByteCount int32 { get; private set }
  internal prop GlyphExtents VulkanTextGlyphExtents { get; private set }
  internal prop GlyphScale int32 { get; private set }

  internal init(bytes []uint8) {
    if bytes.Length > MaxByteCapacity { throw ArgumentOutOfRangeException("bytes") }
    ByteBuffer = bytes
    Reset()
  }

  internal func EnsureByteCapacity(required int32) bool {
    if required < 0 || required > MaxGrowableByteCapacity { return false }
    if required <= ByteBuffer.Length { return true }
    ByteBuffer = [Math.Min(ArrayGrowthCapacity(ByteBuffer.Length, required, 4096), MaxGrowableByteCapacity)]uint8
    return true
  }

  internal func Reset() {
    ByteCount = 0
    GlyphExtents = VulkanTextGlyphExtents{}
    GlyphScale = 0
  }

  internal func SetRequiredByteCount(value int32) { let _ = value }

  internal func SetEncoding(byteLength int32, extents VulkanTextGlyphExtents, scale int32, palette uint32) {
    let _ = palette
    ByteCount = byteLength
    GlyphExtents = extents
    GlyphScale = scale
  }
}

internal sealed class VulkanTextShapingWorkspace {
  shared { const MaxGlyphCapacity int32 = 1048576 }

  internal prop GlyphBuffer []VulkanTextGlyph { get; private set }
  internal prop GlyphCapacity int32 { get -> GlyphBuffer.Length }
  internal prop GlyphCount int32 { get; private set }

  internal init(capacity int32) {
    if capacity < 0 || capacity > MaxGlyphCapacity { throw ArgumentOutOfRangeException("capacity") }
    GlyphBuffer = [capacity]VulkanTextGlyph
  }

  internal func Reset() { GlyphCount = 0 }

  internal func SetGlyphCount(value int32) {
    if value < 0 || value > GlyphBuffer.Length { throw ArgumentOutOfRangeException("value") }
    GlyphCount = value
  }
}

internal interface VulkanTextProvider {
  prop ProviderId int32 { get; }
  prop Metrics VulkanHarfBuzzMetrics { get; }
  prop OutlineHintingAvailable bool { get; }
  func ShapeInto(text string, options VulkanTextShapingOptions,
    workspace VulkanTextShapingWorkspace) VulkanTextProviderResult;
  func ShapeInto(text string, itemOffset int32, itemLength int32, options VulkanTextShapingOptions,
    workspace VulkanTextShapingWorkspace) VulkanTextProviderResult;
  func TryGetNominalGlyph(codepoint uint32, out glyphId uint32) bool;
  func EncodeGlyphInto(glyphId uint32, workspace VulkanTextProviderWorkspace, ppem int32) VulkanTextProviderResult;
  func EncodePaintGlyphInto(glyphId uint32, paletteIndex uint32,
    workspace VulkanTextProviderWorkspace) VulkanTextProviderResult;
  func HasColorPaint() bool;
  func HasColorLayers() bool;
  func HasColorBitmaps() bool;
  func HasColorSvg() bool;
  func GlyphHasColorPaint(glyphId uint32) bool;
  func GlyphHasColorLayers(glyphId uint32) bool;
  func TryDecodeColorBitmapGlyph(glyphId uint32, ppem int32, out width int32, out height int32,
    out rgba ([]uint8)?, out extents VulkanTextGlyphExtents, out scale int32) bool;
}

internal data struct VulkanTextVariation {
  var Tag uint32
  var Value float32
}

internal data struct VulkanTextFeature {
  var Tag uint32
  var Value uint32
  var Start uint32
  var End uint32
}

internal data struct VulkanTextShapingOptions {
  var Direction uint32
  var Script uint32
  var Language string?
  var ClusterLevel uint32
  var Flags uint32
  var Features ([]VulkanTextFeature)?
}

internal data struct VulkanTextGlyph {
  var GlyphId uint32
  var Cluster uint32
  var XAdvance int32
  var YAdvance int32
  var XOffset int32
  var YOffset int32
  var Flags uint32
}
