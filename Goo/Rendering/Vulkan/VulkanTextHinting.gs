package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_create() nint;
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_destroy(funcs nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_set_move_to_func(funcs nint, cb nint, data nint, destroy nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_set_line_to_func(funcs nint, cb nint, data nint, destroy nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_set_quadratic_to_func(funcs nint, cb nint, data nint, destroy nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_set_cubic_to_func(funcs nint, cb nint, data nint, destroy nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_funcs_set_close_path_func(funcs nint, cb nint, data nint, destroy nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_font_draw_glyph(font nint, glyph uint32, funcs nint, data nint);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_ot_metrics_get_position_with_fallback(font nint, tag uint32, ref pos int32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_move_to(funcs nint, data nint, ref st VulkanHarfBuzzDrawState, x float32, y float32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_line_to(funcs nint, data nint, ref st VulkanHarfBuzzDrawState, x float32, y float32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_quadratic_to(funcs nint, data nint, ref st VulkanHarfBuzzDrawState,
  cx float32, cy float32, x float32, y float32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_cubic_to(funcs nint, data nint, ref st VulkanHarfBuzzDrawState,
  cx float32, cy float32, dx float32, dy float32, x float32, y float32);
@DllImport("goo-harfbuzz", CallingConvention: CallingConvention.Cdecl)
internal func hb_draw_close_path(funcs nint, data nint, ref st VulkanHarfBuzzDrawState);

private data struct HintSeg(Kind int32, P Vector2, C Vector2, D Vector2) { }
private data struct HintHEdge(Y float32, StartX float32, EndX float32) { }

internal sealed class VulkanTextHinting : IDisposable {
  private let segments List[HintSeg] = List[HintSeg](128)
  private let edges List[float32] = List[float32](32)
  private let fitted List[float32] = List[float32](32)
  private let hEdges List[HintHEdge] = List[HintHEdge](32)
  private var cbState GCHandle
  private var funcs nint
  private var cur Vector2
  private var start Vector2
  private var failed bool
  private var unitsPerPx float32
  private var area float32
  private let units float32
  private let xHeight float32
  private let xHeightOver float32
  private let capHeight float32

  shared {
    private let HOrder Comparison[HintHEdge] = (a HintHEdge, b HintHEdge) -> a.Y.CompareTo(b.Y)
    private func Target(ctx nint) VulkanTextHinting -> cast[VulkanTextHinting](GCHandle.FromIntPtr(ctx).Target!!)
    private func RoundAway(v float32) float32 -> MathF.Round(v, MidpointRounding.AwayFromZero)

    private func TryYBearing(font nint, ch char, out yb int32) bool {
      var (g, ext) = (0u, VulkanTextGlyphExtents{})
      let ok = hb_font_get_nominal_glyph(font, uint32(ch), ref g) != 0u
        && hb_font_get_glyph_extents(font, g, ref ext) != 0u
      yb = ok ? ext.YBearing : 0
      return ok
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DrawMove(cb nint, d nint, s nint, x float32, y float32, ctx nint) ->
      Target(ctx).Move(Vector2(x, y))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DrawLine(cb nint, d nint, s nint, x float32, y float32, ctx nint) ->
      Target(ctx).Line(Vector2(x, y))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DrawQuadratic(cb nint, d nint, s nint, cx float32, cy float32, x float32, y float32, ctx nint) ->
      Target(ctx).Quadratic(Vector2(cx, cy), Vector2(x, y))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DrawCubic(cb nint, d nint, s nint, cx float32, cy float32, dx float32, dy float32,
      x float32, y float32, ctx nint) -> Target(ctx).Cubic(Vector2(cx, cy), Vector2(dx, dy), Vector2(x, y))
    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
    private func DrawClose(cb nint, d nint, s nint, ctx nint) -> Target(ctx).Close()
  }

  internal init(font nint, designScale int32) {
    units = float32(designScale)
    var val = 0
    hb_ot_metrics_get_position_with_fallback(font, VulkanTextTag("xhgt"), ref val)
    xHeight = TryYBearing(font, 'x', out var xb) && xb > 0 && xb <= val ? float32(xb) : float32(val)
    hb_ot_metrics_get_position_with_fallback(font, VulkanTextTag("cpht"), ref val)
    capHeight = float32(val)
    if xHeight > 0.0F && TryYBearing(font, 'o', out var ob)
      && float32(ob) >= xHeight && float32(ob) <= xHeight + units * 0.025F { xHeightOver = float32(ob) }
    funcs = hb_draw_funcs_create()
    if funcs == nint(0) { throw InvalidOperationException("HarfBuzz outline callbacks are unavailable") }
    try {
      cbState = GCHandle.Alloc(this)
      let ctx = GCHandle.ToIntPtr(cbState)
      unsafe {
        hb_draw_funcs_set_move_to_func(funcs, nint(&DrawMove), ctx, nint(0))
        hb_draw_funcs_set_line_to_func(funcs, nint(&DrawLine), ctx, nint(0))
        hb_draw_funcs_set_quadratic_to_func(funcs, nint(&DrawQuadratic), ctx, nint(0))
        hb_draw_funcs_set_cubic_to_func(funcs, nint(&DrawCubic), ctx, nint(0))
        hb_draw_funcs_set_close_path_func(funcs, nint(&DrawClose), ctx, nint(0))
      }
    } catch {
      Dispose()
      rethrow
    }
  }

  internal func Draw(font nint, glyph uint32, draw nint, ppem int32) bool {
    segments.Clear()
    edges.Clear()
    fitted.Clear()
    hEdges.Clear()
    area = 0.0F
    failed = false
    hb_font_draw_glyph(font, glyph, funcs, nint(0))
    if failed { return false }
    let sc = float32(ppem) / (64.0F * units)
    unitsPerPx = 1.0F / sc
    if segments.Count > 0 {
      var (lo, hi) = (segments[0].P.Y, segments[0].P.Y)
      for seg in segments {
        lo = MathF.Min(lo, seg.P.Y)
        hi = MathF.Max(hi, seg.P.Y)
      }
      Edge(lo)
      Edge(hi)
    }
    Edge(0.0F)
    if xHeight > 0.0F { Edge(xHeight) }
    if capHeight > 0.0F { Edge(capHeight) }
    if failed { return false }
    edges.Sort()
    var u = 0
    for i in 0 ... edges.Count {
      if u == 0 || edges[i] != edges[u - 1] {
        edges[u] = edges[i]
        u++
      }
    }
    edges.RemoveRange(u, edges.Count - u)
    let zone = MathF.Min(units * 0.025F, 0.5F / sc)
    let xhPx = xHeightOver > 0.0F ? MathF.Floor(xHeightOver * sc + 0.625F) : RoundAway(xHeight * sc)
    for e in edges {
      let anc = Anchor(e, zone)
      let px = anc == xHeight ? xhPx : RoundAway(anc * sc)
      fitted.Add(fitted.Count == 0 ? px : MathF.Max(px, fitted[fitted.Count - 1]))
    }
    FitHorizontalStems(sc, zone)
    hb_gpu_draw_clear(draw)
    let outF = hb_gpu_draw_get_funcs(draw)
    var st = VulkanHarfBuzzDrawState{}
    for seg in segments {
      switch seg.Kind {
        case 0 { hb_draw_move_to(outF, draw, ref st, seg.P.X, Fit(seg.P.Y)) }
        case 1 { hb_draw_line_to(outF, draw, ref st, seg.P.X, Fit(seg.P.Y)) }
        case 2 { hb_draw_quadratic_to(outF, draw, ref st, seg.C.X, Fit(seg.C.Y), seg.P.X, Fit(seg.P.Y)) }
        case 3 {
          hb_draw_cubic_to(outF, draw, ref st, seg.C.X, Fit(seg.C.Y), seg.D.X, Fit(seg.D.Y),
            seg.P.X, Fit(seg.P.Y))
        }
        case 4 { hb_draw_close_path(outF, draw, ref st) }
      }
    }
    return true
  }

  private func FitHorizontalStems(sc float32, zone float32) {
    hEdges.Sort(HOrder)
    for i in 0 ... hEdges.Count {
      let a = hEdges[i]
      for j in (i + 1) ... hEdges.Count {
        let b = hEdges[j]
        if b.Y <= a.Y || (a.EndX - a.StartX) * (b.EndX - b.StartX) >= 0.0F
          || MathF.Min(a.StartX, a.EndX) >= MathF.Max(b.StartX, b.EndX)
          || MathF.Min(b.StartX, b.EndX) >= MathF.Max(a.StartX, a.EndX) { continue }
        let (lo, hi) = (edges.BinarySearch(a.Y), edges.BinarySearch(b.Y))
        let ink = (a.EndX - a.StartX) * area > 0.0F
        let (loIn, hiIn) = (InZone(a.Y, zone), InZone(b.Y, zone))
        let (loFix, hiFix, w) = (lo == 0 || loIn, hi + 1 == edges.Count || hiIn, (b.Y - a.Y) * sc)
        if ink && hiFix && !loFix { fitted[lo] = MathF.Max(fitted[lo - 1], fitted[hi] - w) }
        else if ink && loFix && !hiFix { fitted[hi] = MathF.Min(fitted[hi + 1], fitted[lo] + w) }
        else if ink && !loFix && !hiFix {
          let rnd = MathF.Max(1.0F, RoundAway(w))
          fitted[lo] = MathF.Max(fitted[lo - 1], RoundAway((a.Y + b.Y) * 0.5F * sc - rnd * 0.5F))
          fitted[hi] = MathF.Min(fitted[hi + 1], fitted[lo] + rnd)
        } else if fitted[lo] == fitted[hi] && Anchor(a.Y, zone) != Anchor(b.Y, zone) {
          let mLo = !loIn && (lo == 0 || fitted[lo] - 1.0F >= fitted[lo - 1])
          let mHi = !hiIn && (hi + 1 == edges.Count || fitted[hi] + 1.0F <= fitted[hi + 1])
          if mLo && (!mHi || (a.Y + b.Y) * 0.5F * sc <= fitted[hi]) { fitted[lo] -= 1.0F }
          else if mHi { fitted[hi] += 1.0F }
        }
        break
      }
    }
  }

  private func InZone(y float32, z float32) bool ->
    (y >= -z && y <= 0.0F) || (xHeight > 0.0F && y >= xHeight && y <= xHeight + z)
      || (capHeight > 0.0F && y >= capHeight && y <= capHeight + z)

  private func Anchor(y float32, z float32) float32 ->
    y >= -z && y <= 0.0F ? 0.0F : (xHeight > 0.0F && y >= xHeight && y <= xHeight + z ? xHeight
      : (capHeight > 0.0F && y >= capHeight && y <= capHeight + z ? capHeight : y))

  private func Horiz(y float32, sx float32, ex float32) {
    Edge(y)
    if hEdges.Count < 32768 { hEdges.Add(HintHEdge(y, sx, ex)) } else { failed = true }
  }

  private func Fit(y float32) float32 {
    if edges.Count == 0 { return y }
    if y <= edges[0] { return y + fitted[0] * unitsPerPx - edges[0] }
    let idx = edges.BinarySearch(y)
    if idx >= 0 { return fitted[idx] * unitsPerPx }
    let hi = ~idx
    if hi < edges.Count {
      let w = (y - edges[hi - 1]) / (edges[hi] - edges[hi - 1])
      return (fitted[hi - 1] + w * (fitted[hi] - fitted[hi - 1])) * unitsPerPx
    }
    let last = edges.Count - 1
    return y + fitted[last] * unitsPerPx - edges[last]
  }

  private func Add(kind int32, p Vector2, c Vector2 = default(Vector2), d Vector2 = default(Vector2)) {
    if segments.Count >= 16384 {
      failed = true
      return
    }
    segments.Add(HintSeg(kind, p, c, d))
    if kind != 0 { area += cur.X * p.Y - p.X * cur.Y }
    cur = p
  }

  private func Edge(y float32) { if edges.Count < 32768 { edges.Add(y) } else { failed = true } }

  private func Move(p Vector2) {
    start = p
    Add(0, p)
  }

  private func Line(p Vector2) {
    if p.Y == cur.Y && p.X != cur.X { Horiz(p.Y, cur.X, p.X) }
    Add(1, p)
  }

  private func Quadratic(c Vector2, p Vector2) {
    let d = cur.Y - 2.0F * c.Y + p.Y
    let t = d != 0.0F ? (cur.Y - c.Y) / d : 0.0F
    if t > 0.0F && t < 1.0F {
      let (a, b) = (Vector2.Lerp(cur, c, t), Vector2.Lerp(c, p, t))
      let m = Vector2.Lerp(a, b, t)
      AddQuad(a, m)
      Horiz(m.Y, a.X, b.X)
      AddQuad(b, p)
    } else { AddQuad(c, p) }
  }

  private func AddQuad(c Vector2, p Vector2) {
    if c.Y == cur.Y && c.X != cur.X { Horiz(cur.Y, cur.X, c.X) }
    if c.Y == p.Y && c.X != p.X { Horiz(p.Y, c.X, p.X) }
    Add(2, p, c)
  }

  private func Cubic(c Vector2, d Vector2, p Vector2) {
    let a = -cur.Y + 3.0F * c.Y - 3.0F * d.Y + p.Y
    let b = 2.0F * (cur.Y - 2.0F * c.Y + d.Y)
    let k = c.Y - cur.Y
    let disc = b * b - 4.0F * a * k
    var (t0, t1) = (0.0F, 0.0F)
    if a == 0.0F { if b != 0.0F { t0 = -k / b } }
    else if disc >= 0.0F {
      let r = MathF.Sqrt(disc)
      let (r0, r1) = ((-b - r) / (2.0F * a), (-b + r) / (2.0F * a))
      t0 = MathF.Min(r0, r1)
      t1 = MathF.Max(r0, r1)
    }
    if t0 > 0.0F && t0 < 1.0F { SplitCubic(c, d, p, t0, t1) }
    else if t1 > 0.0F && t1 < 1.0F { SplitCubic(c, d, p, t1, 0.0F) }
    else { AddCubic(c, d, p) }
  }

  private func SplitCubic(c Vector2, d Vector2, p Vector2, t float32, next float32) {
    let (a, b, e) = (Vector2.Lerp(cur, c, t), Vector2.Lerp(c, d, t), Vector2.Lerp(d, p, t))
    let (f, g) = (Vector2.Lerp(a, b, t), Vector2.Lerp(b, e, t))
    let m = Vector2.Lerp(f, g, t)
    AddCubic(a, f, m)
    Horiz(m.Y, f.X, g.X)
    if next > t && next < 1.0F { SplitCubic(g, e, p, (next - t) / (1.0F - t), 0.0F) }
    else { AddCubic(g, e, p) }
  }

  private func AddCubic(c Vector2, d Vector2, p Vector2) {
    if c.Y == cur.Y && c.X != cur.X { Horiz(cur.Y, cur.X, c.X) }
    if d.Y == p.Y && d.X != p.X { Horiz(p.Y, d.X, p.X) }
    Add(3, p, c, d)
  }

  private func Close() {
    if cur.Y == start.Y && cur.X != start.X { Horiz(start.Y, cur.X, start.X) }
    Add(4, start)
  }

  public func Dispose() {
    if funcs != nint(0) {
      hb_draw_funcs_destroy(funcs)
      funcs = nint(0)
    }
    if cbState.IsAllocated { cbState.Free() }
  }
}
