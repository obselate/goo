package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Runtime.Intrinsics
import System.Threading

private data struct SoftwareGlyphRange(Start int32, End int32) { }

private struct SoftwarePreparedGlyph {
  internal var Mask SoftwareGlyphMask
  internal var Pending int32
  internal var Left int32
  internal var Top int32
  internal var Foreground Vector4
  internal var Contrast float32
  internal var GammaSlope float32
  internal var GammaOffset float32
}

private struct SoftwareGlyphMaskJob {
  internal var Key SoftwareGlyphKey
  internal var Atlas []uint8 = Array.Empty[uint8]()
  internal var AtlasLength int32
  internal var Bounds Vector4
  internal var Mask SoftwareGlyphMask
}

private struct SoftwareGlyphCacheEntry {
  internal var Mask SoftwareGlyphMask
  internal var Bytes int64
  internal var LastUse int64
}

private sealed partial class SoftwarePreparedText {
  private const GlyphMaskBudgetBytes int64 = 32 * 1024 * 1024
  private let glyphMasks Dictionary[SoftwareGlyphKey, SoftwareGlyphCacheEntry] = Dictionary[SoftwareGlyphKey, SoftwareGlyphCacheEntry]()
  private let evictionKeys List[SoftwareGlyphKey] = List[SoftwareGlyphKey]()
  private var glyphMaskBytes int64
  private var generation int64
  private let pendingMasks Dictionary[SoftwareGlyphKey, int32] = Dictionary[SoftwareGlyphKey, int32]()
  private var jobs []SoftwareGlyphMaskJob = Array.Empty[SoftwareGlyphMaskJob]()
  private var jobCount int32
  private var nextJob int32
  private var damage VulkanDamageRegion
  private var ranges []SoftwareGlyphRange = Array.Empty[SoftwareGlyphRange]()
  private var glyphs []SoftwarePreparedGlyph = Array.Empty[SoftwarePreparedGlyph]()
  private var glyphCount int32
  private var textScene VulkanTextScene
  private var atlases VulkanTextAtlasSet

  internal prop PendingCount int32 { get -> jobCount }
  internal prop Glyphs []SoftwarePreparedGlyph { get -> glyphs }

  internal func Range(index int32) SoftwareGlyphRange -> ranges[index]

  internal func LookupBitmap(id ResourceId) SoftwareImage? -> textScene.LookupBitmap(id)

  internal func ClearCache() {
    glyphMasks.Clear()
    evictionKeys.Clear()
    glyphMaskBytes = 0L
  }

  internal func Prepare(frame SceneFrame, textScene VulkanTextScene, atlases VulkanTextAtlasSet, scale Vector2,
    damage VulkanDamageRegion) {
    generation++
    if !Object.ReferenceEquals(this.textScene, textScene) || !Object.ReferenceEquals(this.atlases, atlases) {
      glyphMasks.Clear()
      glyphMaskBytes = 0L
      this.textScene = textScene
      this.atlases = atlases
    }
    if jobCount != 0 {
      Array.Clear(jobs, 0, jobCount)
      pendingMasks.Clear()
      jobCount = 0
    }
    nextJob = 0
    this.damage = damage
    let previous = glyphCount
    glyphCount = 0
    let count = frame.CachedTextSegmentCount
    if ranges.Length < count { ranges = [count]SoftwareGlyphRange }
    for index in 0 ... count {
      let start = glyphCount
      let supported = PrepareSegment(frame, frame.CachedTextSegments[index], scale)
      ranges[index] = SoftwareGlyphRange(supported ? start : -1, glyphCount)
    }
    if previous > glyphCount { Array.Clear(glyphs, glyphCount, previous - glyphCount) }
  }

  private func PrepareSegment(frame SceneFrame, reference CachedTextSegmentRefRecord, scale Vector2) bool {
    guard let segment = reference.Segment else { return false }
    for index in 0 ... segment.RunCount {
      if segment.Runs[index].PipelineKind > 1u { return false }
    }
    for index in 0 ... segment.RecordCount {
      if segment.Records[index].glyphInput_y > uint32(SoftwareTextEffectMode.BlurShadow) { return false }
    }
    var scroll = Vector2.Zero
    var cursor = reference.TransformIndex
    while cursor >= 0 {
      let record = frame.Transforms[cursor]
      if record.IsScrollPlacement { scroll += Vector2(record.ScrollPixelX, record.ScrollPixelY) }
      cursor = record.ParentIndex
    }
    for index in 0 ... segment.RunCount {
      let run = segment.Runs[index]
      let atlasIndex = atlases.FindIndex(run.AtlasId)
      let bytes = textScene.AtlasBytes(atlasIndex, out var byteLength)
      for glyph in run.FirstInstance ... (run.FirstInstance + run.InstanceCount) {
        PrepareGlyph(bytes, byteLength, run.AtlasId.Version, in segment.Records[glyph], scroll, scale, run.PipelineKind == 1u)
      }
    }
    return true
  }

  private func PrepareGlyph(atlas []uint8, atlasLength int32, atlasVersion uint64, in record HbGpuTextInstanceRecord,
    scroll Vector2, textScale Vector2, colored bool) {
    let scale = Vector2(record.transform_m00, record.transform_m11) * textScale
    let diagonal = record.transform_m01 == 0.0F && record.transform_m10 == 0.0F
    if (!colored && record.foreground_w <= 0.0F) || (diagonal && (scale.X == 0.0F || scale.Y == 0.0F)) { return }
    let linear = Vector4(scale.X, record.transform_m01 * textScale.Y, record.transform_m10 * textScale.X, scale.Y)
    let translation = Vector2(record.transform_m30, record.transform_m31)
    let origin = if diagonal {
      let run = Vector2(record.runOrigin_x, record.runOrigin_y)
      let scaledRun = run * textScale
      Vector2(MathF.Round(scaledRun.X), MathF.Floor(scaledRun.Y + 0.5F)) + (translation - run) * textScale - scroll
    } else { translation * textScale - scroll }
    let snappedOrigin = Vector2(MathF.Round(origin.X * 64.0F) * (1.0F / 64.0F),
      MathF.Round(origin.Y * 64.0F) * (1.0F / 64.0F))
    let px = int32(MathF.Floor(snappedOrigin.X))
    let py = int32(MathF.Floor(snappedOrigin.Y))
    let phase = snappedOrigin - Vector2(float32(px), float32(py))
    let glyph = int32(record.glyphInput_x)
    let mode = colored ? SoftwareTextEffectMode.ColorPaint : SoftwareTextEffectMode(record.glyphInput_y)
    let foreground = Vector4(record.foreground_x, record.foreground_y, record.foreground_z, record.foreground_w)
    let bounds = Vector4(record.glyphBounds_x, record.glyphBounds_y, record.glyphBounds_z, record.glyphBounds_w)
    let details = colored ? foreground : mode == SoftwareTextEffectMode.Fill ? Vector4.Zero : bounds
    let radius = BitConverter.Int32BitsToSingle(int32(record.glyphInput_w))
    let key = SoftwareGlyphKey(atlasVersion, glyph, linear, phase, mode, details, radius)
    var pending = -1
    var mask = SoftwareGlyphMask{}
    if glyphMasks.TryGetValue(key, out var entry) {
      mask = entry.Mask
      if entry.LastUse != generation {
        entry.LastUse = generation
        glyphMasks[key] = entry
      }
    } else {
      let first = Vector2(linear.X, linear.Y)
      let second = Vector2(linear.Z, linear.W)
      let a = first * bounds.X
      let b = first * bounds.Z
      let c = second * bounds.Y
      let d = second * bounds.W
      let minimum = origin + Vector2.Min(a, b) + Vector2.Min(c, d)
      let maximum = origin + Vector2.Max(a, b) + Vector2.Max(c, d)
      if maximum.X + 1.0F <= float32(damage.X) || maximum.Y + 1.0F <= float32(damage.Y)
        || minimum.X - 1.0F >= float32(damage.Right) || minimum.Y - 1.0F >= float32(damage.Bottom) { return }
      if !pendingMasks.TryGetValue(key, out pending) {
        pending = jobCount
        if jobs.Length == jobCount { Array.Resize(ref jobs, Math.Max(32, jobCount * 2)) }
        jobs[jobCount] = SoftwareGlyphMaskJob{Key: key, Atlas: atlas, AtlasLength: atlasLength, Bounds: bounds}
        pendingMasks.Add(key, jobCount)
        jobCount++
      }
    }
    var contrast float32
    var slope float32
    var offset float32
    if !colored && mode != SoftwareTextEffectMode.BlurShadow {
      let rgb = Vector3.Clamp(Vector3(foreground.X, foreground.Y, foreground.Z) / Math.Clamp(foreground.W, 0.0F, 1.0F),
        Vector3.Zero, Vector3.One)
      let brightness = Vector3.Dot(rgb, Vector3(0.30F, 0.59F, 0.11F))
      contrast = Math.Clamp(4.0F * (0.75F - brightness), 0.0F, 1.0F)
      slope = 0.14805442F * brightness - 0.89459451F
      offset = 1.47590801F * brightness - 0.32466824F
    }
    if glyphCount == glyphs.Length { Array.Resize(ref glyphs, Math.Max(64, glyphs.Length * 2)) }
    glyphs[glyphCount] = SoftwarePreparedGlyph{Mask: mask, Pending: pending, Left: px + mask.Left, Top: py + mask.Top,
      Foreground: foreground, Contrast: contrast, GammaSlope: slope, GammaOffset: offset}
    glyphCount++
  }

  internal func GenerateMasks() {
    while true {
      let index = Interlocked.Increment(&nextJob) - 1
      if index >= jobCount { return }
      let job = jobs[index]
      let key = job.Key
      let atlas = MemoryMarshal.Cast[uint8, int16](ReadOnlySpan[uint8](job.Atlas, 0, job.AtlasLength))
      if key.Mode == SoftwareTextEffectMode.ColorPaint {
        jobs[index].Mask = SoftwareGlyphCoverage.PaintMask(atlas, key, job.Bounds, key.Details)
      } else {
        let coverage = SoftwareGlyphCoverage(atlas, key.Glyph)
        if key.Linear.Y != 0.0F || key.Linear.Z != 0.0F {
          jobs[index].Mask = coverage.AffineMask(atlas, job.Bounds, key.Linear, key.Phase, key.Mode, key.Radius)
        } else {
          let scale = Vector2(key.Linear.X, key.Linear.W)
          jobs[index].Mask = if key.Mode == SoftwareTextEffectMode.Fill {
            coverage.Mask(atlas, job.Bounds, scale, key.Phase)
          } else { coverage.EffectMask(atlas, job.Bounds, scale, key.Phase, key.Mode, key.Radius) }
        }
      }
    }
  }

  internal func PublishMasks() {
    for index in 0 ... jobCount {
      let job = jobs[index]
      let mask = job.Mask
      let bytes = mask.Pixels.LongLength + (mask.Colors?.LongLength ?? 0L) * 4L + 160L
      if bytes > GlyphMaskBudgetBytes { continue }
      if glyphMaskBytes + bytes > GlyphMaskBudgetBytes { EvictGlyphMasks(bytes) }
      if glyphMaskBytes + bytes <= GlyphMaskBudgetBytes {
        glyphMasks[job.Key] = SoftwareGlyphCacheEntry{Mask: mask, Bytes: bytes, LastUse: generation}
        glyphMaskBytes += bytes
      }
    }
    for index in 0 ... glyphCount {
      let pending = glyphs[index].Pending
      if pending < 0 { continue }
      let mask = jobs[pending].Mask
      glyphs[index].Mask = mask
      glyphs[index].Left += mask.Left
      glyphs[index].Top += mask.Top
    }
    Array.Clear(jobs, 0, jobCount)
    pendingMasks.Clear()
    jobCount = 0
  }

  private func EvictGlyphMasks(required int64) {
    let target = Math.Max(0L, GlyphMaskBudgetBytes - GlyphMaskBudgetBytes / 4L - required)
    evictionKeys.Clear()
    for pair in glyphMasks {
      if pair.Value.LastUse < generation { evictionKeys.Add(pair.Key) }
    }
    if evictionKeys.Count == 0 {
      glyphMasks.Clear()
      glyphMaskBytes = 0L
      return
    }
    var minUse = generation
    for key in evictionKeys {
      let use = glyphMasks[key].LastUse
      if use < minUse { minUse = use }
    }
    let cutoff = minUse + Math.Max(1L, (generation - minUse) / 2L)
    for key in evictionKeys {
      if glyphMaskBytes <= target { break }
      let entry = glyphMasks[key]
      if entry.LastUse <= cutoff {
        glyphMasks.Remove(key)
        glyphMaskBytes -= entry.Bytes
      }
    }
    if glyphMaskBytes + required > GlyphMaskBudgetBytes {
      for key in evictionKeys {
        if glyphMaskBytes <= target { break }
        if glyphMasks.TryGetValue(key, out var entry) {
          glyphMasks.Remove(key)
          glyphMaskBytes -= entry.Bytes
        }
      }
    }
    if glyphMaskBytes + required > GlyphMaskBudgetBytes {
      glyphMasks.Clear()
      glyphMaskBytes = 0L
    }
    evictionKeys.Clear()
  }
}

private sealed partial class SoftwareRasterBand {
  private func DrawText(pixels Span[uint32], index int32) bool {
    let placement = text.Range(index)
    if placement.Start < 0 { return false }
    let glyphs = text.Glyphs
    if pathClipCount == 0 {
      for glyph in placement.Start ... placement.End { PaintGlyph[SoftwareWithoutPathClip](pixels, in glyphs[glyph]) }
    } else {
      for glyph in placement.Start ... placement.End { PaintGlyph[SoftwareWithPathClip](pixels, in glyphs[glyph]) }
    }
    return true
  }

  private func PaintGlyph[TClip](pixels Span[uint32], in glyph SoftwarePreparedGlyph) {
    let mask = glyph.Mask
    let left = glyph.Left
    let top = glyph.Top
    var x0 = Math.Max(damage.X, left)
    var y0 = Math.Max(damage.Y, top)
    var x1 = Math.Min(damage.Right, left + mask.Width)
    var y1 = Math.Min(damage.Bottom, top + mask.Height)
    if x1 <= x0 || y1 <= y0 { return }
    var clipLeft = float32(x0)
    var clipTop = float32(y0)
    var clipRight = float32(x1)
    var clipBottom = float32(y1)
    for index in 0 ... clipCount { clipBoxes[index].ClampBounds(ref clipLeft, ref clipTop, ref clipRight, ref clipBottom) }
    x0 = Math.Max(x0, CeilPixel(clipLeft))
    y0 = Math.Max(y0, CeilPixel(clipTop))
    x1 = Math.Min(x1, CeilPixel(clipRight))
    y1 = Math.Min(y1, CeilPixel(clipBottom))
    if x1 <= x0 || y1 <= y0 { return }
    if let colors = mask.Colors {
      let full = typeof(TClip) == typeof(SoftwareWithoutPathClip) && clipCount == 0
      for y in y0 ... y1 {
        let row = pixels.Slice(RowOffset(y, x0), x1 - x0)
        let offset = (y - top) * mask.Width - left
        for x in x0 ... x1 {
          let color = colors[offset + x]
          if color != 0u { Blend(ref row[x - x0], Decode(color) * ImageCoverage[TClip](x, y, full)) }
        }
      }
      return
    }
    for y in y0 ... y1 {
      let rowOffset = (y - top) * mask.Width - left
      let row = pixels.Slice(RowOffset(y, x0), x1 - x0)
      let sy = float32(y) + 0.5F
      var x = x0
      if typeof(TClip) == typeof(SoftwareWithoutPathClip) && clipCount == 0 && x1 - x0 >= 4 {
        x += BlendGlyphVectors(row, mask.Pixels, rowOffset + x0, in glyph)
      }
      for column in x ... x1 {
        let coverage = float32(mask.Pixels[rowOffset + column]) / 255.0F
        if coverage <= 0.0F { continue }
        var clip = 1.0F
        if typeof(TClip) == typeof(SoftwareWithPathClip) { clip = PathClipCoverage(column, y) }
        for index in 0 ... clipCount { clip *= clipBoxes[index].Coverage(float32(column) + 0.5F, sy) }
        let alpha = coverage * (glyph.Contrast + 1.0F) / (coverage * glyph.Contrast + 1.0F)
        let gamma = glyph.GammaSlope * alpha + glyph.GammaOffset
        Blend(ref row[column - x0], glyph.Foreground * ((alpha + alpha * (1.0F - alpha) * gamma) * clip))
      }
    }
  }

  shared {
    @MethodImpl(MethodImplOptions.AggressiveOptimization)
    private func BlendGlyphVectors(row Span[uint32], mask []uint8, offset int32, in glyph SoftwarePreparedGlyph) int32 {
      let end = row.Length & ~3
      let one = Vector128.Create(1.0F)
      let maximum = Vector128.Create(255.0F)
      let contrast = Vector128.Create(glyph.Contrast)
      let slope = Vector128.Create(glyph.GammaSlope)
      let intercept = Vector128.Create(glyph.GammaOffset)
      let foreground = glyph.Foreground
      var x = 0
      while x < end {
        let i = offset + x
        let packed = Vector128.CreateScalar(Unsafe.ReadUnaligned[uint32](in mask[i]))
        let lanes = Vector128.WidenLower(Vector128.WidenLower(Vector128.AsByte(packed)))
        let coverage = Vector128.ConvertToSingle(Vector128.AsInt32(lanes)) / maximum
        let alpha = coverage * (contrast + one) / (coverage * contrast + one)
        let weight = alpha + alpha * (one - alpha) * (slope * alpha + intercept)
        let keep = (one - weight * Vector128.Create(foreground.W)) / maximum
        let dst = Vector128.LoadUnsafe(in row[x])
        let result = GlyphChannel(dst, foreground.Z, weight, keep)
          | (GlyphChannel(dst >> 8, foreground.Y, weight, keep) << 8)
          | (GlyphChannel(dst >> 16, foreground.X, weight, keep) << 16)
          | (GlyphChannel(dst >> 24, foreground.W, weight, keep) << 24)
        Vector128.StoreUnsafe(result, ref row[x])
        x += 4
      }
      return end
    }

    @MethodImpl(MethodImplOptions.AggressiveInlining)
    private func GlyphChannel(dst Vector128[uint32], foreground float32, weight Vector128[float32],
      keep Vector128[float32]) Vector128[uint32] {
      let background = Vector128.ConvertToSingle(Vector128.AsInt32(dst & Vector128.Create(255u)))
      let channel = weight * Vector128.Create(foreground) + background * keep
      return RoundByteVector(Vector128.MinNative(Vector128.MaxNative(channel, Vector128[float32].Zero),
        Vector128.Create(1.0F)))
    }
  }
}
