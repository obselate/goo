package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Linq
import System.Xml
import System.Xml.Linq

internal partial class SvgParser {
  private func xfAttr(el XElement) SvgMatrix -> ParseTransform(attr(el, "transform"), el)

  private func BuildShape(el XElement, n ParsedSvgNode, path SvgPathData, st SvgStyle) {
    ReserveCurves(path)
    let b = path.Bounds()
    n.PathData = path
    n.IsPath = LocalName(el) == "path"
    n.FillRule = st.FillRule
    n.FillOpacity = st.FillOpacity
    n.Fill = ParsePaint(st.Fill, st.FillOpacity, b, el)
    if let raw = st.Stroke && !IsNone(raw) {
      let p = ParsePaint(raw, st.StrokeOpacity, b, el) ?? throw Fail(el, "empty stroke")
      need(p.Gradient == nil, el, "gradient stroke unsupported")
      if let vals = st.Dashes { reserveDashes(vals.Length, el) }
      n.StrokeOpacity = st.StrokeOpacity
      n.Stroke = Stroke(p, st.StrokeWidth, st.StrokeCap, st.StrokeJoin,
        st.MiterLimit, st.VectorEffect, st.Dashes, st.DashOffset)
    }
  }

  private func ApplyClip(n ParsedSvgNode, val string?, el XElement, vp SvgViewport, fs float64) {
    guard let raw = val else { return }
    let id = parseUrl(raw, el, "clip-path")
    need(defs.TryGetValue(id, out var cel) && LocalName(cel) == "clipPath", el, "missing clipPath '#$id'")
    let units = attr(cel, "clipPathUnits") ?? "userSpaceOnUse"
    let obb = units == "objectBoundingBox"
    need(obb || units == "userSpaceOnUse", cel, "bad clipPathUnits")
    let clipVp = obb ? SvgViewport(0.0, 0.0, 1.0, 1.0) : vp
    var clipT = xfAttr(cel)
    if obb {
      let b = n.ComputeBounds()
      let (bw, bh) = (b.MaxX - b.MinX, b.MaxY - b.MinY)
      if !b.Valid || bw <= 0.0 || bh <= 0.0 { return }
      clipT = SvgMatrix(bw, 0.0, 0.0, bh, b.MinX, b.MinY) * clipT
    }
    let (clip, cs) = (SvgPathData(), ResolveStyle(cel, SvgStyle.Default, clipVp))
    var (rule, hasRule) = (FillRule.NonZero, false)
    for c in cel.Elements() { addClipEl(c, cs, clipT, clipVp, fs, clip, ref rule, ref hasRule, 0) }
    need(!clip.IsEmpty, cel, "empty clipPath")
    n.ClipPath = clip
    n.ClipRule = rule
  }

  private func addClipEl(el XElement, st SvgStyle, xf SvgMatrix, vp SvgViewport,
    fs float64, clip SvgPathData, ref rule FillRule, ref hasRule bool, depth int32) {
    need(depth < MaxRenderDepth, el, "clipPath depth")
    let name = LocalName(el)
    if isMeta(name) { return }
    if name == "g" {
      let (gs, nx) = (ResolveStyle(el, st, vp), xf * xfAttr(el))
      for c in el.Elements() { addClipEl(c, gs, nx, vp, fs, clip, ref rule, ref hasRule, depth + 1) }
      return
    }
    if name == "use" {
      guard let href = GetHref(el) else { return }
      need(defs.TryGetValue(href, out var target), el, "missing clip use '#$href'")
      need(activeUse.Add(href), el, "use cycle '#$href'")
      try {
        let us = ResolveStyle(el, st, vp)
        let (x, y) = (slen(el, "x", vp.Width, us.FontSize), slen(el, "y", vp.Height, us.FontSize))
        addClipEl(target, us, xf * xfAttr(el) * SvgMatrix.Translate(x, y), vp, us.FontSize,
          clip, ref rule, ref hasRule, depth + 1)
      } finally { let _ = activeUse.Remove(href) }
      return
    }
    need(isShape(name), el, "bad clip child '$name'")
    let path = ParseGeometry(el, vp, fs, true)
    if path.IsEmpty { return }
    ReserveCurves(path)
    clip.AppendTransformed(path, xf * xfAttr(el))
    let r = ResolveStyle(el, st, vp).ClipRule
    if !hasRule {
      rule = r
      hasRule = true
    } else { need(rule == r, el, "clip paths cannot mix fill rules") }
  }

  private func ParsePaint(val string, op float64, b SvgBounds, el XElement) Paint? {
    if IsNone(val) { return nil }
    let t = val.Trim()
    if ieq(t, "currentColor") { return Paint.CurrentColor.WithOpacity(op) }
    if startsI(t, "url(") { return buildGrad(resolveGrad(parseUrl(t, el, "paint"), el), op, b, el) }
    return Paint(applyOp(parseColor(t, el), op))
  }

  private func resolveGrad(id string, owner XElement) XElement {
    var curId = id
    let (seen, chain) = (HashSet[string](StringComparer.Ordinal), List[XElement]())
    while true {
      need(defs.TryGetValue(curId, out var cur) && LocalName(cur) is ("linearGradient" or "radialGradient"),
        owner, "missing gradient '#$curId'")
      need(seen.Add(curId), cur, "gradient cycle")
      chain.Add(cur)
      guard let href = GetHref(cur) else { break }
      need(chain.Count <= 256, cur, "gradient reference depth exceeds 256")
      curId = href
    }
    var el = chain[chain.Count - 1]
    var i = chain.Count - 2
    while i >= 0 {
      let m = XElement(chain[i])
      for a in el.Attributes() { if m.Attribute(a.Name) == nil { m.SetAttributeValue(a.Name, a.Value) } }
      if !m.Elements().Any() { for c in el.Elements() { m.Add(XElement(c)) } }
      el = m
      i--
    }
    return el
  }

  private func buildGrad(el XElement, op float64, b SvgBounds, owner XElement) Paint {
    let isLin = LocalName(el) == "linearGradient"
    let units = attr(el, "gradientUnits") ?? "objectBoundingBox"
    let tText = attr(el, "gradientTransform")
    let obb = units == "objectBoundingBox"
    need((obb || units == "userSpaceOnUse") && (!obb || blank(tText))
      && (attr(el, "spreadMethod") ?? "pad") == "pad", el, "bad gradient")
    let xf = ParseTransform(tText, el)
    let det = xf.A * xf.D - xf.B * xf.C
    need(fin(det) && det != 0.0, el, "singular gradientTransform")
    let (gx0, gy0, gx1, gy1) = if isLin {
      let p0 = gradPt(el, "x1", "y1", "0%", "0%", obb, b, xf, owner)
      let p1 = gradPt(el, "x2", "y2", "100%", "0%", obb, b, xf, owner)
      need(float32(p0.X) != float32(p1.X) || float32(p0.Y) != float32(p1.Y), el, "equal grad pts")
      (p0.X / vbW, p0.Y / vbH, p1.X / vbW, p1.Y / vbH)
    } else {
      need(!hasAttr(el, "fx") && !hasAttr(el, "fy") && !hasAttr(el, "fr")
        && Math.Abs(xf.B) <= 1e-12 && Math.Abs(xf.C) <= 1e-12, el, "bad radial")
      let c = gradPt(el, "cx", "cy", "50%", "50%", obb, b, xf, owner)
      let raw = (attr(el, "r") ?? "50%").Trim()
      let rad = if raw.EndsWith('%') {
        let pct = parseLoose(raw[.. ^1], owner, "radius") / 100.0
        obb ? pct : pct * Math.Sqrt((vbW * vbW + vbH * vbH) * 0.5)
      } else { ParseLength(raw, 0.0, 16.0, owner, "radius") }
      need(fin(rad) && rad > 0.0, owner, "bad radius")
      let rx = Math.Abs(xf.A) * (obb ? (b.MaxX - b.MinX) * rad : rad)
      let ry = Math.Abs(xf.D) * (obb ? (b.MaxY - b.MinY) * rad : rad)
      let edge = SvgPoint(c.X + rx, c.Y + ry)
      checkGradPt(edge, el, "radial edge")
      need(float32(edge.X) > float32(c.X) && float32(edge.Y) > float32(c.Y), el, "bad radius")
      (c.X / vbW, c.Y / vbH, (edge.X - c.X) / vbW, (edge.Y - c.Y) / vbH)
    }
    let stopEls = el.Elements().ToList()
    need(stopEls.Count >= 2, el, "need >= 2 stops")
    let stops = [stopEls.Count]GradientStop
    var ccMask ([]bool)?
    var lastOff = -1.0
    for i in 0 ... stopEls.Count {
      let se = stopEls[i]
      need(LocalName(se) == "stop" && !se.Elements().Any(), se, "bad stop")
      let off = parseOp(attr(se, "offset") ?? "0", se, "stop offset")
      need(off >= lastOff, se, "unordered stops")
      lastOff = off
      let (rawCol, stopOp) = stopStyle(se)
      need(stopOp >= 0.0 && stopOp <= 1.0, se, "bad stop opacity")
      let a = stopOp * op
      if ieq(rawCol.Trim(), "currentColor") {
        let mask = ccMask ??= [stopEls.Count]bool
        mask[i] = true
        stops[i] = GradientStop(off, Color.FromNormalized(0.0F, 0.0F, 0.0F, float32(Math.Clamp(a, 0.0, 1.0))))
      } else { stops[i] = GradientStop(off, applyOp(parseColor(rawCol, se), a)) }
    }
    return Paint(isLin
      ? cast[Gradient](VectorLinearGradient(gx0, gy0, gx1, gy1, stops, ccMask))
      : cast[Gradient](VectorRadialGradient(gx0, gy0, gx1, gy1, stops, ccMask)))
  }

  private func gradPt(el XElement, ax string, ay string, dx string, dy string,
    obb bool, b SvgBounds, xf SvgMatrix, owner XElement) SvgPoint {
    let p = xf.Apply(SvgPoint(gradCoord(attr(el, ax) ?? dx, obb, b, true, owner),
      gradCoord(attr(el, ay) ?? dy, obb, b, false, owner)))
    checkGradPt(p, el, "gradient point")
    return p
  }

  private func gradCoord(val string, obb bool, b SvgBounds, h bool, owner XElement) float64 {
    let t = val.Trim()
    let pct = t.EndsWith('%')
    let n = pct ? parseLoose(t[.. ^1], owner, "grad") / 100.0 : ParseLength(t, 0.0, 16.0, owner, "grad")
    if obb { return h ? b.MinX + (b.MaxX - b.MinX) * n : b.MinY + (b.MaxY - b.MinY) * n }
    return !pct ? n : (h ? vbX + vbW * n : vbY + vbH * n)
  }

  private func ResolveStyle(el XElement, parent SvgStyle, vp SvgViewport) SvgStyle {
    reserveDashes(parent.Dashes?.Length ?? 0, el)
    var st = parent.CloneForChild()
    for a in el.Attributes() {
      if a.Name.Namespace == XNamespace.None { applyStyle(ref st, a.Name.LocalName, a.Value, el, vp, false) }
    }
    if let decls = styleDecls(attr(el, "style"), el, true) {
      for (k, v) in decls { applyStyle(ref st, k, v, el, vp, true) }
    }
    return st
  }

  private func applyStyle(ref s SvgStyle, raw string, val string, el XElement, vp SvgViewport, strict bool) {
    let key = raw.ToLowerInvariant()
    switch key {
      case "fill" { s.Fill = val }
      case "stroke" { s.Stroke = val }
      case "color" {
        let t = val.Trim()
        if !ieq(t, "inherit") && !ieq(t, "currentColor") { s.LocalColor = parseColor(t, el) }
      }
      case "fill-opacity" { s.FillOpacity = parseOp(val, el, key) }
      case "stroke-opacity" { s.StrokeOpacity = parseOp(val, el, key) }
      case "opacity" { s.LocalOpacity = parseOp(val, el, key) }
      case "stroke-width" { s.StrokeWidth = nonNegLen(val, vp.Diagonal, s.FontSize, el, key) }
      case "stroke-linecap" { s.StrokeCap = parseCap(val, el) }
      case "stroke-linejoin" { s.StrokeJoin = parseJoin(val, el) }
      case "stroke-miterlimit" { s.MiterLimit = parseMiter(val, el) }
      case "stroke-dasharray" {
        let d = parseDash(val, el, MaxTotalDash - resDashes)
        resDashes += d?.Length ?? 0
        s.Dashes = d
      }
      case "stroke-dashoffset" { s.DashOffset = ParseLength(val, vp.Diagonal, s.FontSize, el, key) }
      case "fill-rule" { s.FillRule = parseRule(val, el, key) }
      case "clip-rule" { s.ClipRule = parseRule(val, el, key) }
      case "clip-path" { s.ClipPath = IsNone(val) ? nil : val }
      case "display" { s.DisplayNone = IsNone(val) }
      case "visibility" { s.DisplayNone = low(val) is "hidden" or "collapse" }
      case "vector-effect" {
        s.VectorEffect = switch low(val) {
          case "none": VectorEffect.None
          case "non-scaling-stroke": VectorEffect.NonScalingStroke
          default: throw Fail(el, "bad vector-effect")
        }
      }
      case "overflow" { s.OverflowVisible = ieq(val.Trim(), "visible") }
      case "font-family" {
        let fam = val.Trim().Trim('\'', '"')
        if fam.Length > 0 { s.FontFamily = fam }
      }
      case "font-size" {
        let sz = ParseLength(val, s.FontSize, s.FontSize, el, key)
        need(sz > 0.0, el, "bad font-size")
        s.FontSize = sz
      }
      case "font-weight" {
        let v = low(val)
        s.FontWeight = switch v {
          case "normal": 400.0 case "bold" or "bolder": 700.0 case "lighter": 300.0
          default: Math.Clamp(parseLoose(v, el, key), 100.0, 900.0)
        }
      }
      case "font-style" {
        s.FontStyle = (low(val) is "italic" or "oblique") ? FontStyle.Italic : FontStyle.Normal
      }
      case "letter-spacing" {
        let v = val.Trim()
        s.LetterSpacing = ieq(v, "normal") ? 0.0 : ParseLength(v, vp.Width, s.FontSize, el, key)
      }
      case "text-decoration" {
        let v = low(val)
        s.TextDecoration = (v.Contains("underline", StringComparison.Ordinal)
          ? TextDecoration.Underline : TextDecoration.None)
          | (v.Contains("line-through", StringComparison.Ordinal)
          ? TextDecoration.LineThrough : TextDecoration.None)
      }
      case "text-anchor" {
        s.TextAnchor = switch low(val) {
          case "start": VectorTextAnchor.Start case "middle": VectorTextAnchor.Middle
          case "end": VectorTextAnchor.End default: throw Fail(el, "bad text-anchor")
        }
      }
      case "dominant-baseline", "alignment-baseline" {
        s.DominantBaseline = switch low(val) {
          case "central" or "middle": VectorTextBaseline.Central
          case "hanging" or "text-before-edge" or "text-top": VectorTextBaseline.Hanging
          default: VectorTextBaseline.Alphabetic
        }
      }
      case "color-interpolation", "color-interpolation-filters", "shape-rendering",
        "enable-background", "stop-color", "stop-opacity", "pointer-events",
        "text-rendering", "image-rendering", "paint-order", "isolation", "mix-blend-mode" { }
      default { need(!strict, el, "unsupported style '$key'") }
    }
  }

  private func reserveDashes(count int32, el XElement) {
    need(count <= MaxTotalDash - resDashes, el, "dash entry count exceeds 262144")
    resDashes += count
  }

  private func ParseTransform(val string?, el XElement) SvgMatrix {
    guard let raw = val else { return SvgMatrix.Identity }
    if blank(raw) { return SvgMatrix.Identity }
    var sc = SvgScanner(raw, li(el), "transform")
    var res = SvgMatrix.Identity
    while sc.TryReadTransformName(out var name) {
      sc.ReadTransformArguments(xfBuf)
      res *= buildTransform(name, xfBuf, el)
    }
    sc.RequireEnd()
    return res
  }

  private func ParseAnimation(el XElement, n ParsedSvgNode, vp SvgViewport, fs float64) {
    let isXf = LocalName(el) == "animateTransform"
    let key = attrLow(el, "attributeName", isXf ? "transform" : "")
    need(isXf ? key == "transform" : (key.Length > 0 && key != "transform"), el, "bad attributeName")
    var trackKey = key
    let (slot, kind) = if isXf {
      trackKey = attrLow(el, "type")
      need(trackKey is ("matrix" or "translate" or "scale" or "rotate" or "skewx" or "skewy"), el, "bad type")
      (0, VectorAnimationKind.Transform)
    } else {
      switch key {
        case "d" or "path": {
          need(n.IsPath && n.PathData != nil, el, "morph needs path")
          (2, VectorAnimationKind.Morph)
        }
        case "opacity": (1, VectorAnimationKind.Opacity)
        case "fill" or "stroke": {
          need(n.PathData != nil, el, "shape required")
          let isFill = key == "fill"
          let p = (isFill ? n.Fill : n.Stroke?.Paint) ?? throw Fail(el, "no static paint")
          need(p.Gradient == nil && !p.IsCurrentColor, el, "solid paint required")
          (isFill ? 3 : 4, VectorAnimationKind.Color)
        }
        case "stroke-width" or "stroke-miterlimit" or "stroke-linecap"
          or "stroke-linejoin" or "stroke-dashoffset": {
          need(n.PathData != nil && n.Stroke != nil, el, "stroke required")
          (5, VectorAnimationKind.Stroke)
        }
        default: throw Fail(el, "unsupported '$key'")
      }
    }
    need(n.Tracks[slot] == Missing, el, "duplicate animation track")
    n.Tracks[slot] = buildTrack(el, n, kind, trackKey, vp, fs)
  }

  private func buildTrack(el XElement, n ParsedSvgNode, kind VectorAnimationKind,
    key string, vp SvgViewport, fs float64) uint32 {
    animPolicy(el)
    let dur = parseDur(attr(el, "dur") ?? "", el)
    let (indef, reps) = repeatCount(el)
    need(aTracks.Count < 65536, el, "animation track limit exceeded")
    let vals = animVals(el, (262144 - aKfs.Count) / reps)
    let exp = checked(int64(vals.Count) * int64(reps))
    need(vals.Count >= 2 && exp <= int64(262144 - aKfs.Count), el, "animation track limit exceeded")
    if kind == VectorAnimationKind.Morph {
      if let bp = n.PathData {
        let ec = checked(int64(bp.CurveCount) * exp)
        need(ec <= 262144L - resMorph, el, "morph curve limit")
        resMorph += ec
      }
    }
    let times = keyTimes(el, vals.Count)
    let calc = attrLow(el, "calcMode", "linear")
    need(calc is ("linear" or "discrete" or "spline"), el, "bad calcMode")
    let splines = keySplines(el, calc, vals.Count)
    let baseKfs = [vals.Count]VectorAnimationKeyframe
    for i in 0 ... vals.Count {
      let ease = switch calc {
        case "discrete" when i < vals.Count - 1: VectorEasingKind.Step
        case "spline" when i < vals.Count - 1: VectorEasingKind.Cubic
        default: VectorEasingKind.Linear
      }
      let sp = i < splines.Count ? splines[i] : (0.0, 0.0, 0.0, 0.0)
      baseKfs[i] = parseKf(vals[i], times[i] * dur, ease, sp, kind, key, el, n, vp, fs)
    }
    let start = aKfs.Count
    for cy in 0 ... reps {
      let off = F32(float64(cy) * dur)
      for kf in baseKfs { aKfs.Add(cy == 0 ? kf : kf with{ Time = kf.Time + off }) }
    }
    aTracks.Add(VectorAnimationTrack(kind, uint32(start), uint32(baseKfs.Length * reps),
      F32(dur * float64(reps)), indef ? VectorAnimationFlags.Loop : 0u))
    return uint32(aTracks.Count - 1)
  }

  private func parseKf(raw string, time float64, ease VectorEasingKind,
    sp (float64, float64, float64, float64), kind VectorAnimationKind, key string,
    el XElement, n ParsedSvgNode, vp SvgViewport, fs float64) VectorAnimationKeyframe {
    let (a, b, c, d, e, f, cs, cc) = switch kind {
      case VectorAnimationKind.Transform: {
        let m = buildTransform(key, ParseNumberList(raw, el, "transform"), el)
        (F32(m.A), F32(m.C), F32(m.B), F32(m.D), F32(m.E), F32(m.F), Missing, 0u)
      }
      case VectorAnimationKind.Opacity:
        (F32(parseOp(raw, el, "opacity")), 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, Missing, 0u)
      case VectorAnimationKind.Color: {
        let col = parseColor(raw, el)
        let op = key == "fill" ? n.FillOpacity : n.StrokeOpacity
        (col.R01, col.G01, col.B01, F32(float64(col.A01) * op), 0.0F, 0.0F, Missing, 0u)
      }
      case VectorAnimationKind.Stroke: {
        let st = n.Stroke ?? throw Fail(el, "no base stroke")
        var (w, miter, cap, join, dOff) = (st.Width, st.MiterLimit, st.Cap, st.Join, st.DashOffset)
        switch key {
          case "stroke-width" { w = nonNegLen(raw, vp.Diagonal, fs, el, key) }
          case "stroke-miterlimit" { miter = parseMiter(raw, el) }
          case "stroke-linecap" { cap = parseCap(raw, el) }
          case "stroke-linejoin" { join = parseJoin(raw, el) }
          case "stroke-dashoffset" { dOff = ParseLength(raw, vp.Diagonal, fs, el, key) }
          default { throw Fail(el, "bad stroke prop") }
        }
        (F32(w), F32(miter), float32(int32(cap)), float32(int32(join)), F32(dOff), 0.0F, Missing, 0u)
      }
      default: {
        let src = n.PathData ?? throw Fail(el, "no base path")
        let tgt = SvgPathParser.Parse(raw, li(el))
        validateMorph(src, tgt, el)
        need(tgt.CurveCount > 0 && tgt.CurveCount <= 262144 - mCurves.Count, el, "morph limit")
        let s = uint32(mCurves.Count)
        for q in tgt.Quadratics { mCurves.Add(VectorAnimationCurve(q.X0, q.Y0, q.CX, q.CY, q.X1, q.Y1)) }
        (0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, s, uint32(tgt.CurveCount))
      }
    }
    return VectorAnimationKeyframe(F32(time), a, b, c, d, e, f, ease,
      F32(sp.Item1), F32(sp.Item2), F32(sp.Item3), F32(sp.Item4), cs, cc)
  }

  shared {
    private func IsAnimEl(el XElement) bool -> LocalName(el) is "animate" or "animateTransform"
    private func IsNone(v string) bool -> ieq(v.Trim(), "none")
    private func splitTrim(s string, sep char) []string ->
      s.Split(sep, StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)

    private func applyOp(col Color, op float64) Color {
      let c = Math.Clamp(op, 0.0, 1.0)
      return c >= 1.0 ? col : col.WithOpacity(float64(col.A01) * c)
    }

    private func parseColor(v string, el XElement) Color {
      need(Color.TryParse(v, out var col), el, "bad color '$v'")
      return col
    }

    private func nonNegLen(v string, basis float64, fs float64, el XElement, key string) float64 {
      let r = ParseLength(v, basis, fs, el, key)
      need(r >= 0.0, el, "negative $key")
      return r
    }

    private func parseMiter(v string, el XElement) float64 {
      let r = parseLoose(v, el, "stroke-miterlimit")
      need(r >= 1.0, el, "bad miterlimit")
      return r
    }

    private func GetHref(el XElement) string? {
      let raw = (attr(el, "href")
        ?? string?(el.Attribute(XName.Get("href", "http://www.w3.org/1999/xlink"))))?.Trim()
      if string.IsNullOrEmpty(raw) { return nil }
      if raw.StartsWith('#') { return raw[1 ..] }
      throw SvgParseException("external ref")
    }

    private func checkGradPt(p SvgPoint, el XElement, field string) {
      need(p.IsFinite && Single.IsFinite(float32(p.X)) && Single.IsFinite(float32(p.Y)), el, "bad $field")
    }

    private func splitSemi(raw string, el XElement, limit int32) List[string] {
      let res = List[string]()
      let sp = raw.AsSpan()
      var start = 0
      while start < sp.Length {
        let next = sp.Slice(start).IndexOf(';')
        let end = next < 0 ? sp.Length : start + next
        let item = sp.Slice(start, end - start).Trim()
        start = end + 1
        if item.Length == 0 { continue }
        need(limit <= 0 || res.Count < limit, el, "animation track limit exceeded")
        res.Add(item.ToString())
      }
      return res
    }

    private func styleDecls(inline string?, el XElement, checkCss bool) List[(string, string)]? {
      if inline == nil { return nil }
      if checkCss {
        let sp = inline.AsSpan()
        need(sp.IndexOf('{') < 0 && sp.IndexOf('}') < 0 && sp.IndexOf('@') < 0, el, "bad CSS")
      }
      let list = List[(string, string)]()
      for decl in splitSemi(inline, el, 0) {
        let sep = decl.IndexOf(':')
        need(sep > 0, el, "bad style decl")
        list.Add((low(decl[.. sep]), decl[(sep + 1) ..].Trim()))
      }
      return list
    }

    private func stopStyle(el XElement) (string, float64) {
      var color = attr(el, "stop-color") ?? "#000000"
      var op = parseLoose(attr(el, "stop-opacity") ?? "1", el, "stop-opacity")
      if let decls = styleDecls(attr(el, "style"), el, false) {
        for (k, v) in decls {
          if k == "stop-color" { color = v }
          else if k == "stop-opacity" { op = parseLoose(v, el, "stop-opacity") }
          else { throw Fail(el, "unsupported style '$k'") }
        }
      }
      return (color, op)
    }

    private func parseDash(val string, el XElement, rem int32) ([]float64)? {
      if IsNone(val) { return nil }
      var sc = SvgScanner(val, li(el), "stroke-dasharray")
      let raw = List[float64]()
      while sc.TryReadNumber(out var n) {
        need(raw.Count < 1024, el, "stroke-dasharray entry count exceeds 1024")
        need(n >= 0.0, el, "bad dasharray")
        raw.Add(n)
      }
      let count = raw.Count
      let norm = count % 2 == 0 ? count : count * 2
      need(count > 0, el, "bad dasharray")
      need(norm <= 1024, el, "stroke-dasharray entry count exceeds 1024")
      need(norm <= rem, el, "dash entry count exceeds 262144")
      var (allZero, res) = (true, [norm]float64)
      for i in 0 ... count {
        let v = raw[i]
        if v != 0.0 { allZero = false }
        res[i] = v
        if norm != count { res[count + i] = v }
      }
      need(!allZero, el, "zero dasharray")
      return res
    }

    private func parseUrl(val string, el XElement, field string) string {
      let t = val.Trim()
      need(startsI(t, "url(") && t.EndsWith(')'), el, "bad $field url")
      let id = t[4 .. ^1].Trim().Trim('\'', '"')
      need(id.StartsWith('#') && id.Length > 1 && !id[1 ..].Contains('#'), el, "bad $field url")
      return id[1 ..]
    }

    private func parseCap(v string, el XElement) StrokeCap -> switch low(v) {
      case "butt": StrokeCap.Butt case "round": StrokeCap.Round case "square": StrokeCap.Square
      default: throw Fail(el, "bad linecap")
    }

    private func parseJoin(v string, el XElement) StrokeJoin -> switch low(v) {
      case "miter": StrokeJoin.Miter case "round": StrokeJoin.Round case "bevel": StrokeJoin.Bevel
      default: throw Fail(el, "bad linejoin")
    }

    private func parseRule(v string, el XElement, field string) FillRule -> switch low(v) {
      case "nonzero": FillRule.NonZero case "evenodd": FillRule.EvenOdd
      default: throw Fail(el, "bad $field")
    }

    private func parseOp(v string, el XElement, field string) float64 {
      let r = parseLoose(v, el, field)
      need(r >= 0.0 && r <= 1.0, el, "bad $field")
      return r
    }

    private func parseLoose(v string, el XElement, field string) float64 {
      let sp = v.AsSpan().Trim()
      return sp.Length > 0 && sp[sp.Length - 1] == '%'
        ? parseSpan(sp.Slice(0, sp.Length - 1), el, field) / 100.0 : parseSpan(sp, el, field)
    }

    private func parseSpan(sp ReadOnlySpan[char], el XElement, field string) float64 {
      let ok = float64.TryParse(sp, NumberStyles.Float, CultureInfo.InvariantCulture, out var r)
      need(ok && fin(r), el, "bad $field")
      return r
    }

    private func ParseLength(val string, basis float64, fs float64, el XElement, field string) float64 {
      let sp = val.AsSpan().Trim()
      need(sp.Length > 0, el, "bad $field")
      let last = sp[sp.Length - 1]
      if last == '%' {
        need(basis > 0.0, el, "no basis for %")
        return parseSpan(sp.Slice(0, sp.Length - 1), el, field) / 100.0 * basis
      }
      if sp.Length > 1 && (last is 'q' or 'Q') && char.IsDigit(sp[sp.Length - 2]) {
        return parseSpan(sp.Slice(0, sp.Length - 1), el, field) * (96.0 / 101.6)
      }
      if sp.Length > 2 {
        let f = switch sp.Slice(sp.Length - 2).ToString().ToLowerInvariant() {
          case "px": 1.0 case "pt": 96.0 / 72.0 case "pc": 16.0 case "in": 96.0
          case "cm": 96.0 / 2.54 case "mm": 96.0 / 25.4 case "em": fs case "ex": fs * 0.5
          default: 0.0
        }
        if f != 0.0 { return parseSpan(sp.Slice(0, sp.Length - 2), el, field) * f }
      }
      return parseSpan(sp, el, field)
    }

    private func ParseNumberList(val string, el XElement, field string) List[float64] {
      var sc = SvgScanner(val, li(el), field)
      let vals = List[float64]()
      while sc.TryReadNumber(out var n) { vals.Add(n) }
      return vals
    }

    private func buildTransform(name string, v IReadOnlyList[float64], el XElement) SvgMatrix {
      let m = switch name {
        case "matrix" when v.Count == 6: SvgMatrix(v[0], v[1], v[2], v[3], v[4], v[5])
        case "translate" when v.Count is 1 or 2: SvgMatrix.Translate(v[0], v.Count == 2 ? v[1] : 0.0)
        case "scale" when v.Count is 1 or 2: SvgMatrix(v[0], 0.0, 0.0, v.Count == 2 ? v[1] : v[0], 0.0, 0.0)
        case "rotate" when v.Count is 1 or 3: {
          let rad = v[0] * Math.PI / 180.0
          let (co, si) = (Math.Cos(rad), Math.Sin(rad))
          let rot = SvgMatrix(co, si, -si, co, 0.0, 0.0)
          v.Count == 1 ? rot : SvgMatrix.Translate(v[1], v[2]) * rot * SvgMatrix.Translate(-v[1], -v[2])
        }
        case "skewx" when v.Count == 1: SvgMatrix(1.0, 0.0, Math.Tan(v[0] * Math.PI / 180.0), 1.0, 0.0, 0.0)
        case "skewy" when v.Count == 1: SvgMatrix(1.0, Math.Tan(v[0] * Math.PI / 180.0), 0.0, 1.0, 0.0, 0.0)
        default: throw Fail(el, "bad transform '$name'")
      }
      need(fin(m.A) && fin(m.B) && fin(m.C) && fin(m.D) && fin(m.E) && fin(m.F), el, "bad transform")
      return m
    }

    private func ViewportTransform(dx float64, dy float64, dw float64, dh float64,
      vbx float64, vby float64, vbw float64, vbh float64, par string) SvgMatrix {
      let parts = splitTrim(par, ' ')
      let align = parts.Length > 0 ? parts[0] : "xMidYMid"
      let (sx, sy) = (dw / vbw, dh / vbh)
      if ieq(align, "none") { return SvgMatrix(sx, 0.0, 0.0, sy, dx - vbx * sx, dy - vby * sy) }
      let sc = (parts.Length > 1 && ieq(parts[1], "slice")) ? Math.Max(sx, sy) : Math.Min(sx, sy)
      let ax = startsI(align, "xMin") ? 0.0 : (startsI(align, "xMax") ? 1.0 : 0.5)
      let ay = align.EndsWith("YMin", StringComparison.OrdinalIgnoreCase) ? 0.0
        : (align.EndsWith("YMax", StringComparison.OrdinalIgnoreCase) ? 1.0 : 0.5)
      return SvgMatrix(sc, 0.0, 0.0, sc,
        dx + (dw - vbw * sc) * ax - vbx * sc, dy + (dh - vbh * sc) * ay - vby * sc)
    }

    private func animPolicy(el XElement) {
      if let b = attr(el, "begin") { need(b.Trim() is ("0" or "0s" or "0ms"), el, "bad begin") }
      need(attrLow(el, "attributeType", "auto") is ("auto" or "xml")
        && attrLow(el, "additive", "replace") == "replace"
        && attrLow(el, "accumulate", "none") == "none"
        && attrLow(el, "restart", "always") == "always"
        && attrLow(el, "fill", "remove") == "freeze"
        && !hasAttr(el, "end") && !hasAttr(el, "repeatDur") && !hasAttr(el, "min") && !hasAttr(el, "max"),
        el, "bad SMIL timing")
    }

    private func animVals(el XElement, limit int32) List[string] {
      if let values = attr(el, "values") {
        need(!hasAttr(el, "from") && !hasAttr(el, "to") && !hasAttr(el, "by"), el, "conflicting values")
        return splitSemi(values, el, limit)
      }
      let (from, to) = (attr(el, "from"), attr(el, "to"))
      need(from != nil && to != nil && !hasAttr(el, "by"), el, "need values or from/to")
      return List[string]{ from!!.Trim(), to!!.Trim() }
    }

    private func keyTimes(el XElement, count int32) List[float64] {
      guard let raw = attr(el, "keyTimes") else {
        let res = List[float64](count)
        for i in 0 ... count { res.Add(float64(i) / float64(count - 1)) }
        return res
      }
      let vals = splitTrim(raw, ';').Select((v string) -> parseLoose(v, el, "keyTimes")).ToList()
      need(vals.Count == count && vals.Count >= 2 && vals[0] == 0.0 && vals[vals.Count - 1] == 1.0,
        el, "bad keyTimes")
      for i in 1 ... vals.Count {
        need(vals[i] >= vals[i - 1] && vals[i] >= 0.0 && vals[i] <= 1.0, el, "unordered keyTimes")
      }
      return vals
    }

    private func keySplines(el XElement, calc string,
      count int32) List[(float64, float64, float64, float64)] {
      let raw = attr(el, "keySplines")
      need(calc != "spline" || raw != nil, el, "missing keySplines")
      if raw == nil { return List[(float64, float64, float64, float64)]() }
      need(calc == "spline", el, "unexpected keySplines")
      let res = List[(float64, float64, float64, float64)]()
      for part in raw.Split(';', StringSplitOptions.TrimEntries) {
        let v = ParseNumberList(part, el, "keySplines")
        need(v.Count == 4 && !v.Any((x float64) -> x < 0.0 || x > 1.0), el, "bad keySpline")
        res.Add((v[0], v[1], v[2], v[3]))
      }
      need(res.Count == count - 1, el, "keySplines count")
      return res
    }

    private func repeatCount(el XElement) (bool, int32) {
      let raw = attrLow(el, "repeatCount", "1")
      if raw == "indefinite" { return (true, 1) }
      let v = parseSpan(raw.AsSpan(), el, "repeatCount")
      need(v >= 1.0 && v <= 64.0 && Math.Truncate(v) == v, el, "bad repeatCount")
      return (false, int32(v))
    }

    private func parseDur(val string, el XElement) float64 {
      let t = low(val)
      need(t.Length > 0 && t != "indefinite", el, "bad dur")
      let isMs = t.EndsWith("ms", StringComparison.Ordinal)
      let num = isMs ? t[.. ^2] : (t.EndsWith('s') ? t[.. ^1] : t)
      let r = parseSpan(num.AsSpan(), el, "dur")
      need(r > 0.0, el, "bad dur")
      return r * (isMs ? 0.001 : 1.0)
    }

    private func validateMorph(basePath SvgPathData, target SvgPathData, el XElement) {
      need(basePath.Contours.Count == target.Contours.Count, el, "morph contour mismatch")
      for i in 0 ... basePath.Contours.Count {
        let (bc, tc) = (basePath.Contours[i], target.Contours[i])
        need(bc.Closed == tc.Closed && (bc.End - bc.Start) == (tc.End - tc.Start), el, "morph contour $i")
        for (qs, c) in [](List[PathQuadratic], PathContour){ (basePath.Quadratics, bc), (target.Quadratics, tc) } {
          need(c.End > c.Start, el, "empty morph contour")
          for j in c.Start + 1 ... c.End {
            let (p, cur) = (qs[j - 1], qs[j])
            need(cur.X0 == p.X1 && cur.Y0 == p.Y1, el, "disconnected morph contour")
          }
          if c.Closed {
            let (f, l) = (qs[c.Start], qs[c.End - 1])
            need(l.X1 == f.X0 && l.Y1 == f.Y0, el, "open morph contour")
          }
        }
      }
    }
  }
}
