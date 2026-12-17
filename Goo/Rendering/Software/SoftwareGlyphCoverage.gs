package Goo

import System
import System.Numerics
import System.Runtime.InteropServices

private enum SwTextMode {
  Fill;
  OffsetShadow;
  Stroke;
  BlurShadow;
  ColorPaint;
}

private data struct SwGlyphKey(AtlasVer uint64, Glyph int32, Linear Vector4, Phase Vector2,
  Mode SwTextMode, Details Vector4, Radius float32) { }
private data struct SwGlyphRange(Start int32, End int32) { }
private data struct SwPrepGlyph(Mask SwGlyphMask, Left int32, Top int32, Fg Vector4, Gamma Vector3) { }
private data struct SwGlyphMask(Left int32, Top int32, Width int32, Height int32,
  Pixels []uint8, Colors ([]uint32)?) { }

private sealed class SwText {
  private let masks SwLruCache[SwGlyphKey, SwGlyphMask] = SwLruCache[SwGlyphKey, SwGlyphMask](32 * 1024 * 1024)
  private var dmg VulkanDamageRegion
  internal var Ranges []SwGlyphRange = Array.Empty[SwGlyphRange]()
  internal var Glyphs []SwPrepGlyph = Array.Empty[SwPrepGlyph]()
  private var count int32
  private var scene VulkanTextScene
  private var atlases VulkanTextAtlasSet

  internal func LookupBitmap(id ResourceId) SoftwareImage? -> scene.LookupBitmap(id)
  internal func ClearCache() { masks.Clear() }

  internal func Prepare(frame SceneFrame, textScene VulkanTextScene, atlases VulkanTextAtlasSet,
    scale Vector2, damage VulkanDamageRegion) {
    masks.NextGen()
    if !Object.ReferenceEquals(scene, textScene) || !Object.ReferenceEquals(this.atlases, atlases) {
      masks.Clear()
      scene = textScene
      this.atlases = atlases
    }
    dmg = damage
    let prev = count
    count = 0
    let n = frame.CachedTextSegmentCount
    if Ranges.Length < n { Ranges = [n]SwGlyphRange }
    for i in 0 ... n {
      let s = count
      Ranges[i] = SwGlyphRange(PrepSeg(frame, frame.CachedTextSegments[i], scale) ? s : -1, count)
    }
    if prev > count { Array.Clear(Glyphs, count, prev - count) }
  }

  private func PrepSeg(frame SceneFrame, r CachedTextSegmentRefRecord, scale Vector2) bool {
    guard let seg = r.Segment else { return false }
    for i in 0 ... seg.RunCount { if seg.Runs[i].PipelineKind > 1u { return false } }
    for i in 0 ... seg.RecordCount {
      if seg.Records[i].glyphInput_y > uint32(SwTextMode.BlurShadow) { return false }
    }
    var scroll = Vector2.Zero
    var cur = r.TransformIndex
    while cur >= 0 {
      let t = frame.Transforms[cur]
      if t.IsScrollPlacement { scroll += Vector2(t.ScrollPixelX, t.ScrollPixelY) }
      cur = t.ParentIndex
    }
    for i in 0 ... seg.RunCount {
      let run = seg.Runs[i]
      let bytes = scene.AtlasBytes(atlases.FindIndex(run.AtlasId), out var len)
      let atlas = MemoryMarshal.Cast[uint8, int16](ReadOnlySpan[uint8](bytes, 0, len))
      for g in run.FirstInstance ... (run.FirstInstance + run.InstanceCount) {
        PrepGlyph(atlas, run.AtlasId.Version, in seg.Records[g], scroll, scale, run.PipelineKind == 1u)
      }
    }
    return true
  }

  private func PrepGlyph(atlas ReadOnlySpan[int16], ver uint64, in r HbGpuTextInstanceRecord,
    scroll Vector2, scale Vector2, colored bool) {
    let sc = Vector2(r.transform_m00, r.transform_m11) * scale
    let diag = r.transform_m01 == 0.0F && r.transform_m10 == 0.0F
    if (!colored && r.foreground_w <= 0.0F) || (diag && (sc.X == 0.0F || sc.Y == 0.0F)) { return }
    let lin = Vector4(sc.X, r.transform_m01 * scale.Y, r.transform_m10 * scale.X, sc.Y)
    let tr = Vector2(r.transform_m30, r.transform_m31)
    let orig = if diag {
      let run = Vector2(r.runOrigin_x, r.runOrigin_y)
      let sr = run * scale
      Vector2(MathF.Round(sr.X), MathF.Floor(sr.Y + 0.5F)) + (tr - run) * scale - scroll
    } else { tr * scale - scroll }
    let px = int32(MathF.Floor(orig.X))
    let py = int32(MathF.Floor(orig.Y))
    let mode = colored ? SwTextMode.ColorPaint : SwTextMode(r.glyphInput_y)
    let fg = Vector4(r.foreground_x, r.foreground_y, r.foreground_z, r.foreground_w)
    let b = Vector4(r.glyphBounds_x, r.glyphBounds_y, r.glyphBounds_z, r.glyphBounds_w)
    let key = SwGlyphKey(ver, int32(r.glyphInput_x), lin, orig - Vector2(float32(px), float32(py)),
      mode, colored ? fg : (mode == SwTextMode.Fill ? Vector4.Zero : b),
      BitConverter.Int32BitsToSingle(int32(r.glyphInput_w)))
    if !masks.TryGet(key, out var mask) {
      let f = Vector2(lin.X, lin.Y)
      let s = Vector2(lin.Z, lin.W)
      let lo = orig + Vector2.Min(f * b.X, f * b.Z) + Vector2.Min(s * b.Y, s * b.W)
      let hi = orig + Vector2.Max(f * b.X, f * b.Z) + Vector2.Max(s * b.Y, s * b.W)
      if hi.X + 1.0F <= float32(dmg.X) || hi.Y + 1.0F <= float32(dmg.Y)
        || lo.X - 1.0F >= float32(dmg.Right) || lo.Y - 1.0F >= float32(dmg.Bottom) { return }
      mask = colored ? SwGlyphCov.PaintMask(atlas, key, b, fg)
        : SwGlyphCov(atlas, key.Glyph).RenderMask(atlas, b, lin, key.Phase, mode, key.Radius)
      masks.Add(key, mask, mask.Pixels.LongLength + (mask.Colors?.LongLength ?? 0L) * 4L + 160L)
    }
    var gamma = Vector3.Zero
    if !colored && mode != SwTextMode.BlurShadow {
      let lum = Vector3.Dot(Vector3.Clamp(Vector3(fg.X, fg.Y, fg.Z) / Sat(fg.W),
        Vector3.Zero, Vector3.One), Vector3(0.30F, 0.59F, 0.11F))
      gamma = Vector3(Sat(4.0F * (0.75F - lum)),
        0.14805442F * lum - 0.89459451F, 1.47590801F * lum - 0.32466824F)
    }
    if count == Glyphs.Length { Array.Resize(ref Glyphs, Math.Max(64, Glyphs.Length * 2)) }
    Glyphs[count] = SwPrepGlyph(mask, px + mask.Left, py + mask.Top, fg, gamma)
    count++
  }
}

private sealed partial class SwBand {
  private func DrawText(px Span[uint32], idx int32) bool {
    let p = text.Ranges[idx]
    if p.Start < 0 { return false }
    for g in p.Start ... p.End { PaintGlyph(px, in text.Glyphs[g]) }
    return true
  }

  private func PaintGlyph(px Span[uint32], in g SwPrepGlyph) {
    let m = g.Mask
    let box = ClampedRect(float32(g.Left), float32(g.Top),
      float32(g.Left + m.Width), float32(g.Top + m.Height))
    if box.IsEmpty { return }
    let free = pathClipCount == 0 && clipCount == 0
    for y in box.Y ... box.Bottom {
      let rOff = (y - g.Top) * m.Width - g.Left
      let row = px.Slice(RowOff(y, box.X), box.Width)
      for x in box.X ... box.Right {
        if let cols = m.Colors {
          let c = cols[rOff + x]
          if c != 0u { SwBlend(ref row[x - box.X], SwDecode(c) * (free ? 1.0F : ClipCov(x, y))) }
          continue
        }
        let cov = float32(m.Pixels[rOff + x]) / 255.0F
        if cov <= 0.0F { continue }
        let clip = free ? 1.0F : ClipCov(x, y)
        if clip <= 0.0F { continue }
        let a = cov * (g.Gamma.X + 1.0F) / (cov * g.Gamma.X + 1.0F)
        let gm = g.Gamma.Y * a + g.Gamma.Z
        SwBlend(ref row[x - box.X], g.Fg * ((a + a * (1.0F - a) * gm) * clip))
      }
    }
  }
}

/// Port of HarfBuzz hb-gpu-fragment.glsl, hb-gpu-vertex.glsl, and hb-gpu-paint-fragment.glsl.
/// Copyright (C) 2026 Behdad Esfahbod
/// Copyright (C) 2017 Eric Lengyel
/// The Slug coverage algorithm is by Eric Lengyel: https://github.com/EricLengyel/Slug
/// Permission is hereby granted, without written agreement and without license or royalty fees,
/// to use, copy, modify, and distribute this software and its documentation for any purpose,
/// provided that the above copyright notice and the following two paragraphs appear in all copies of
/// this software.
/// IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR DIRECT, INDIRECT, SPECIAL,
/// INCIDENTAL, OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS
/// DOCUMENTATION, EVEN IF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
/// THE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
/// THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE. THE SOFTWARE
/// PROVIDED HEREUNDER IS ON AN "AS IS" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO
/// PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
private struct SwGlyphCov {
  private let glyph int32
  internal let ext Vector4
  private let hBands int32
  private let vBands int32
  private let upem float32
  private let bScale Vector2
  private let bOff Vector2

  internal init(atlas ReadOnlySpan[int16], loc int32) {
    glyph = loc
    let h = glyph * 4
    ext = Vector4(float32(atlas[h]), float32(atlas[h + 1]), float32(atlas[h + 2]),
      float32(atlas[h + 3])) * 0.25F
    hBands = int32(atlas[h + 4])
    vBands = int32(atlas[h + 5])
    upem = MathF.Min(float32(atlas[h + 6]), float32(atlas[h + 7]))
    bScale = Vector2(float32(vBands), float32(hBands))
      / Vector2.Max(Vector2(ext.Z - ext.X, ext.W - ext.Y), Vector2(1.0F / 65536.0F))
    bOff = -Vector2(ext.X, ext.Y) * bScale
  }

  internal func RenderMask(atlas ReadOnlySpan[int16], b Vector4, lin Vector4, phase Vector2,
    mode SwTextMode, radius float32) SwGlyphMask {
    let q = SwGlyphQuad(b, lin, phase)
    if q.Area <= 0.0F { return SwGlyphMask(0, 0, 0, 0, Array.Empty[uint8](), nil) }
    let m = MakeMask(q.Min, q.Max)
    if hBands <= 0 || vBands <= 0 { return m }
    let inv = q.Inv
    let dx = Vector2(inv.M11, inv.M12) * 0.25F
    let dy = Vector2(inv.M21, inv.M22) * 0.25F
    let ppu = q.Ppu
    let pad = Vector2.Abs(dx) + Vector2.Abs(dy) + Vector2(0.5F) / Vector2.Max(ppu, Vector2(0.0001F))
    let ppem = upem / MathF.Max(MathF.Max(1.0F / ppu.X, 1.0F / ppu.Y), 1e-6F)
    let bl = ppem >= 16.0F ? 0.0F : (ppem <= 8.0F ? 1.0F : SmoothStep(16.0F, 8.0F, ppem))
    let stroke = mode == SwTextMode.Stroke
    let taps = radius <= 0.0F ? Vector2.Zero
      : (stroke ? Vector2(radius, radius * 0.70710678F)
        : (mode == SwTextMode.BlurShadow
          ? Vector2(MathF.Max(radius * 0.5F, 0.0001F)) / Vector2.Max(ppu, Vector2(0.0001F)) : Vector2.Zero))
    for y in 0 ... m.Height {
      let sy = float32(m.Top + y) + 0.5F - phase.Y
      for x in 0 ... m.Width {
        let pt = Vector2.Transform(Vector2(float32(m.Left + x) + 0.5F - phase.X, sy), inv)
        if !q.Contains(pt) { continue }
        var cov float32
        if mode == SwTextMode.Fill {
          if pt.X + pad.X < ext.X || pt.X - pad.X > ext.Z
            || pt.Y + pad.Y < ext.Y || pt.Y - pad.Y > ext.W { continue }
          if bl == 0.0F { cov = Sample(atlas, pt, ppu) } else {
            let sub = ppu * 2.0F
            let ms = (Sample(atlas, pt - dx - dy, sub) + Sample(atlas, pt + dx - dy, sub)
              + Sample(atlas, pt + dx + dy, sub) + Sample(atlas, pt - dx + dy, sub)) * 0.25F
            cov = bl == 1.0F ? ms : Sample(atlas, pt, ppu) * (1.0F - bl) + ms * bl
          }
        } else {
          cov = Sample(atlas, pt, ppu)
          if taps.X > 0.0F {
            if !stroke { cov *= 0.20417996F }
            for tap in 0 ... 8 {
              let s = Sample(atlas,
                pt + SwTaps.Offsets[tap] * (stroke ? Vector2(tap < 4 ? taps.X : taps.Y) : taps), ppu)
              cov = stroke ? MathF.Max(cov, s) : cov + s * (tap < 4 ? 0.1238414F : 0.07511361F)
            }
          }
        }
        m.Pixels[y * m.Width + x] = uint8(MathF.Round(cov * 255.0F))
      }
    }
    return m
  }

  internal func Sample(atlas ReadOnlySpan[int16], pt Vector2, sc Vector2) float32 {
    let h = Math.Clamp(int32(pt.Y * bScale.Y + bOff.Y), 0, hBands - 1)
    let v = Math.Clamp(int32(pt.X * bScale.X + bOff.X), 0, vBands - 1)
    return CombineSlug(Ray(atlas, (glyph + 2 + h) * 4, pt.X, pt.Y, sc.X, false),
      Ray(atlas, (glyph + 2 + hBands + v) * 4, pt.Y, pt.X, sc.Y, true))
  }

  private func Ray(atlas ReadOnlySpan[int16], band int32, along float32, across float32,
    ppu float32, vert bool) Vector2 {
    let low = along < float32(atlas[band + 3]) * 0.25F
    let first = (glyph + int32(atlas[band + (low ? 2 : 1)]) + 32768) * 4
    let off = vert ? 1 : 0
    var cov = 0.0F
    var wt = 0.0F
    for idx in 0 ... int32(atlas[band]) {
      let c = (glyph + int32(atlas[first + idx * 4]) + 32768) * 4
      let q = Tri(atlas, c + off)
      let p = q - Vector3(along)
      if (low ? Min3(p.X, p.Y, p.Z) : -Max3(p.X, p.Y, p.Z)) * ppu > 0.5F { break }
      let n = Tri(atlas, c + 1 - off)
      let dist = n.X - across
      let code = CurveCode(dist, n.Y - across, n.Z - across)
      if code == 0u { continue }
      let a = n.X - n.Y * 2.0F + n.Z
      let b = n.X - n.Y
      let d = MathF.Sqrt(MathF.Max(b * b - a * dist, 0.0F))
      let aA = q.X - q.Y * 2.0F + q.Z
      let bA = (q.X - q.Y) * 2.0F
      for slot in 0 ... 2 {
        if (code & (1u << (slot * 8))) == 0u { continue }
        let t = a == 0.0F ? dist * (0.5F / b) : (slot == 0 ? b - d : b + d) / a
        let r = ((aA * t - bA) * t + p.X) * ppu
        let contrib = Sat(0.5F + r * (low ? -1.0F : 1.0F))
        cov += slot == 0 ? contrib : -contrib
        wt = MathF.Max(wt, Sat(1.0F - MathF.Abs(r) * 2.0F))
      }
    }
    return Vector2(low != vert ? -cov : cov, wt)
  }

  shared {
    internal func PaintMask(atlas ReadOnlySpan[int16], g SwGlyphKey, b Vector4, fg Vector4) SwGlyphMask {
      let q = SwGlyphQuad(b, g.Linear, g.Phase)
      if q.Area <= 0.0F { return SwGlyphMask(0, 0, 0, 0, Array.Empty[uint8](), nil) }
      let m = MakeMask(q.Min, q.Max, true)
      let cols = m.Colors!!
      let start = g.Glyph * 4
      let count = int32(atlas[start])
      let ops = start + int32(atlas[start + 8]) * 4
      let margin = Vector2(2.0F) / q.Ppu
      for y in 0 ... m.Height {
        let sy = float32(m.Top + y) + 0.5F - g.Phase.Y
        for x in 0 ... m.Width {
          let pt = Vector2.Transform(Vector2(float32(m.Left + x) + 0.5F - g.Phase.X, sy), q.Inv)
          if q.Contains(pt) {
            cols[y * m.Width + x] = SwEncode(EvalPaint(atlas, start, ops, count, pt, q.Ppu, margin, fg))
          }
        }
      }
      return m
    }
  }
}

private func Tri(atlas ReadOnlySpan[int16], i int32) Vector3 ->
  Vector3(float32(atlas[i]), float32(atlas[i + 2]), float32(atlas[i + 4])) * 0.25F

private func MakeMask(lo Vector2, hi Vector2, colored bool = false) SwGlyphMask {
  let l = CeilPx(lo.X)
  let t = CeilPx(lo.Y)
  let w = CeilPx(hi.X) - l
  let h = CeilPx(hi.Y) - t
  return SwGlyphMask(l, t, w, h, colored ? Array.Empty[uint8]() : [w * h]uint8,
    colored ? [w * h]uint32 : nil)
}

private func EvalPaint(atlas ReadOnlySpan[int16], start int32, ops int32, count int32,
  pt Vector2, sc Vector2, margin Vector2, fg Vector4) Vector4 {
  var groups ([]Vector4)? = nil
  var color = Vector4.Zero
  var depth = 0
  var cur = ops
  for i in 0 ... count {
    let kind = int32(atlas[cur])
    let flags = int32(atlas[cur + 1])
    if kind == 2 || kind == 3 {
      if kind == 2 {
        if depth < 4 {
          let g = groups ??= [4]Vector4
          g[depth] = color
          depth++
        }
        color = Vector4.Zero
      } else if depth > 0 {
        depth--
        color = CompPaint(color, groups!![depth], flags)
      }
      cur += 4
      continue
    }
    if kind != 0 && kind != 1 { break }
    var cov = PaintClip(atlas, start, cur + 2, pt, sc, margin)
    if cov > 0.0F && (flags & 0x100) != 0 { cov *= PaintClip(atlas, start, cur + 4, pt, sc, margin) }
    if cov > 0.0F && (flags & 0x200) != 0 { cov *= PaintClip(atlas, start, cur + 6, pt, sc, margin) }
    if cov > 0.0F {
      let layer = kind == 0 ? PaintCol(atlas, cur + 8, (flags & 1) != 0, fg)
        : PaintGrad(atlas, start + PaintOff(atlas, cur + 8) * 4, flags & 255,
            int32(atlas[cur + 10]), int32(atlas[cur + 11]), pt, fg)
      let src = layer * cov
      color = src + color * (1.0F - src.W)
    }
    cur += 12
  }
  return color
}

private func PaintOff(atlas ReadOnlySpan[int16], i int32) int32 ->
  (int32(atlas[i]) << 16) | (int32(atlas[i + 1]) & 65535)

private func PaintClip(atlas ReadOnlySpan[int16], start int32, off int32, pt Vector2,
  sc Vector2, m Vector2) float32 {
  let g = SwGlyphCov(atlas, start / 4 + PaintOff(atlas, off))
  let e = g.ext
  return pt.X < e.X - m.X || pt.Y < e.Y - m.Y || pt.X > e.Z + m.X || pt.Y > e.W + m.Y
    ? 0.0F : g.Sample(atlas, pt, sc)
}

private func PaintCol(atlas ReadOnlySpan[int16], i int32, useFg bool, cur Vector4) Vector4 {
  let a = float32(atlas[i + 3]) / 32767.0F
  return useFg ? Vector4(cur.X, cur.Y, cur.Z, 1.0F) * (a * cur.W)
    : Vector4(float32(atlas[i]) / 32767.0F * a, float32(atlas[i + 1]) / 32767.0F * a,
        float32(atlas[i + 2]) / 32767.0F * a, a)
}

private func PaintGrad(atlas ReadOnlySpan[int16], start int32, kind int32, ext int32,
  stops int32, pt Vector2, fg Vector4) Vector4 {
  let mat = start + (kind == 1 ? 8 : 4)
  let del = pt - Vector2(float32(atlas[start]), float32(atlas[start + 1]))
  let p = Vector2(del.X * float32(atlas[mat]) + del.Y * float32(atlas[mat + 1]),
    del.X * float32(atlas[mat + 2]) + del.Y * float32(atlas[mat + 3])) / 1024.0F
  let d = Vector2(float32(atlas[start + 2]), float32(atlas[start + 3]))
  var t float32
  if kind == 0 {
    let den = Vector2.Dot(d, d)
    if den < 1e-6F { return Vector4.Zero }
    t = Vector2.Dot(p, d) / den
  } else if kind == 1 {
    let r0 = float32(atlas[start + 4])
    let dr = float32(atlas[start + 5]) - r0
    let a = Vector2.Dot(d, d) - dr * dr
    let b = -2.0F * (Vector2.Dot(p, d) + r0 * dr)
    let c = Vector2.Dot(p, p) - r0 * r0
    if MathF.Abs(a) > 1e-6F {
      let disc = b * b - 4.0F * a * c
      if disc < 0.0F { return Vector4.Zero }
      let root = MathF.Sqrt(disc)
      t = (-b + root) / (2.0F * a)
      if r0 + t * dr < 0.0F { t = (-b - root) / (2.0F * a) }
    } else if MathF.Abs(b) < 1e-6F { return Vector4.Zero } else { t = -c / b }
  } else if kind == 2 {
    let first = d.X / 16384.0F
    let span = d.Y / 16384.0F - first
    if MathF.Abs(span) < 1e-6F { return Vector4.Zero }
    var ang = MathF.Atan2(p.Y, p.X) / MathF.PI
    if ang < 0.0F { ang += 2.0F }
    t = (ang - first) / span
  } else { return Vector4.Zero }
  t = ext == 1 ? Frac(t) : (ext == 2 ? 1.0F - MathF.Abs(t - 2.0F * MathF.Floor(t * 0.5F) - 1.0F) : Sat(t))
  var prevOff = 0.0F
  var prev = Vector4.Zero
  for i in 0 ... stops {
    let s = mat + 4 + i * 8
    let off = float32(atlas[s]) / 32767.0F
    let c = PaintCol(atlas, s + 4, (atlas[s + 1] & 1) != 0, fg)
    if t <= off {
      return i == 0 ? c
        : Vector4.Lerp(prev, c, off - prevOff > 1e-6F ? (t - prevOff) / (off - prevOff) : 0.0F)
    }
    prev = c
    prevOff = off
  }
  return prev
}

private func CompPaint(src Vector4, dst Vector4, mode int32) Vector4 {
  let sa = src.W
  let da = dst.W
  let outside = src * (1.0F - da) + dst * (1.0F - sa)
  let a = sa + da - sa * da
  return switch mode {
    case 0: Vector4.Zero
    case 1: src
    case 2: dst
    case 4: dst + src * (1.0F - da)
    case 5: src * da
    case 6: dst * sa
    case 7: src * (1.0F - da)
    case 8: dst * (1.0F - sa)
    case 9: src * da + dst * (1.0F - sa)
    case 10: dst * sa + src * (1.0F - da)
    case 11: outside
    case 12: Vector4.Min(src + dst, Vector4.One)
    case 13, 17, 20: src + dst - src * dst
    case 14, 18, 19, 23: WithA(outside + src * dst, a)
    case 15: WithA(outside + Vector4.Min(src * da, dst * sa), a)
    case 16: WithA(outside + Vector4.Max(src * da, dst * sa), a)
    default: src + dst * (1.0F - sa)
  }
}

private func WithA(v Vector4, a float32) Vector4 -> Vector4(v.X, v.Y, v.Z, a)

private struct SwGlyphQuad {
  internal let Inv Matrix3x2
  internal let Min Vector2
  internal let Max Vector2
  internal let Area float32
  internal let Ppu Vector2
  private let orig Vector2
  private let edgeX Vector2
  private let edgeY Vector2

  internal init(b Vector4, lin Vector4, phase Vector2) {
    let basis = Matrix3x2(lin.X, lin.Y, lin.Z, lin.W, 0.0F, 0.0F)
    if !Matrix3x2.Invert(basis, out var inv) { return }
    Inv = inv
    Ppu = Vector2.One / (Vector2.Abs(Vector2(inv.M11, inv.M12)) + Vector2.Abs(Vector2(inv.M21, inv.M22)))
    let m2 = 2.0F * Vector2(lin.X + lin.Z, lin.Y + lin.W).LengthSquared()
    let a2 = 2.0F * Vector2(lin.X - lin.Z, lin.Y - lin.W).LengthSquared()
    let main = m2 > 1.0F / 16777216.0F ? 1.0F / MathF.Sqrt(m2) : 0.0F
    let anti = a2 > 1.0F / 16777216.0F ? 1.0F / MathF.Sqrt(a2) : 0.0F
    orig = Vector2(b.X - main, b.Y - main)
    let p1 = Vector2(b.Z + anti, b.Y - anti)
    let p2 = Vector2(b.Z + main, b.W + main)
    let p3 = Vector2(b.X - anti, b.W + anti)
    edgeX = p1 - orig
    edgeY = p3 - orig
    Area = edgeX.X * edgeY.Y - edgeX.Y * edgeY.X
    let sa = Vector2.Transform(orig, basis) + phase
    let sb = Vector2.Transform(p1, basis) + phase
    let sc = Vector2.Transform(p2, basis) + phase
    let sd = Vector2.Transform(p3, basis) + phase
    Min = Vector2.Min(Vector2.Min(sa, sb), Vector2.Min(sc, sd))
    Max = Vector2.Max(Vector2.Max(sa, sb), Vector2.Max(sc, sd))
  }

  internal func Contains(pt Vector2) bool {
    let l = pt - orig
    let ac = l.X * edgeY.Y - l.Y * edgeY.X
    let dn = edgeX.X * l.Y - edgeX.Y * l.X
    return ac >= 0.0F && ac <= Area && dn >= 0.0F && dn <= Area
  }
}
