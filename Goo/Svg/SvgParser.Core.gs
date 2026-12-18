package Goo

import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Security
import System.Text
import System.Xml
import System.Xml.Linq

internal struct SvgStyle {
  shared {
    internal prop Default SvgStyle -> SvgStyle{
      Fill: "#000000", FillOpacity: 1.0, StrokeOpacity: 1.0, StrokeWidth: 1.0,
      MiterLimit: 4.0, LocalOpacity: 1.0, FontSize: 16.0, FontWeight: 400.0
    }
  }

  internal var Fill string
  internal var Stroke string?
  internal var FillOpacity float64
  internal var StrokeOpacity float64
  internal var StrokeWidth float64
  internal var StrokeCap StrokeCap
  internal var StrokeJoin StrokeJoin
  internal var MiterLimit float64
  internal var DashOffset float64
  internal var Dashes ([]float64)?
  internal var VectorEffect VectorEffect
  internal var FillRule FillRule
  internal var ClipRule FillRule
  internal var LocalOpacity float64
  internal var ClipPath string?
  internal var LocalColor Color?
  internal var DisplayNone bool
  internal var OverflowVisible bool
  internal var FontFamily string?
  internal var FontSize float64
  internal var FontWeight float64
  internal var FontStyle FontStyle
  internal var LetterSpacing float64
  internal var TextDecoration TextDecoration
  internal var TextAnchor VectorTextAnchor
  internal var DominantBaseline VectorTextBaseline

  internal func CloneForChild() SvgStyle {
    var s = this
    s.VectorEffect = VectorEffect.None
    s.LocalOpacity = 1.0
    s.ClipPath = nil
    s.LocalColor = nil
    s.OverflowVisible = false
    return s
  }
}

internal sealed class ParsedSvgNode {
  shared { private const M uint32 = VectorAnimationFlags.MissingIndex }
  internal let Children List[ParsedSvgNode] = List[ParsedSvgNode]()
  internal let Tracks []uint32 = []uint32{ M, M, M, M, M, M }
  internal var Transform SvgMatrix = SvgMatrix.Identity
  internal var Opacity float64 = 1.0
  internal var LocalColor Color?
  internal var PathData SvgPathData?
  internal var IsPath bool
  internal var Fill Paint?
  internal var FillOpacity float64 = 1.0
  internal var Stroke Stroke?
  internal var StrokeOpacity float64 = 1.0
  internal var FillRule FillRule
  internal var ClipPath SvgPathData?
  internal var ClipRule FillRule
  internal var Text VectorText?
  internal var Index int32

  internal func ComputeBounds() SvgBounds {
    var res = PathData?.Bounds() ?? SvgBounds.Empty
    for c in Children {
      let cb = c.ComputeBounds()
      if !cb.Valid { continue }
      if c.Transform.IsIdentity { res = res.Union(cb) }
      else {
        for i in 0 ... 4 {
          let p = c.Transform.Apply(SvgPoint((i & 1) == 0 ? cb.MinX : cb.MaxX, i < 2 ? cb.MinY : cb.MaxY))
          res = res.Union(SvgBounds(p.X, p.Y, p.X, p.Y, true))
        }
      }
    }
    return res
  }
}

internal partial class SvgParser {
  private let defs Dictionary[string, XElement] = Dictionary[string, XElement](StringComparer.Ordinal)
  private let activeUse HashSet[string] = HashSet[string](StringComparer.Ordinal)
  private let nodes List[ParsedSvgNode] = List[ParsedSvgNode]()
  private let aPaints List[VectorAnimationPaint] = List[VectorAnimationPaint]()
  private let aStrokes List[VectorAnimationStroke] = List[VectorAnimationStroke]()
  private let aTracks List[VectorAnimationTrack] = List[VectorAnimationTrack]()
  private let aKfs List[VectorAnimationKeyframe] = List[VectorAnimationKeyframe]()
  private let mCurves List[VectorAnimationCurve] = List[VectorAnimationCurve]()
  private let aDashes List[float32] = List[float32]()
  private let xfBuf List[float64] = List[float64](6)
  private var resCurves int32
  private var resDashes int32
  private var resMorph int64
  private var vbX float64
  private var vbY float64
  private var vbW float64
  private var vbH float64

  private init() { }

  private func Parse(root XElement) VectorAsset {
    need(LocalName(root) == "svg", root, "root must be 'svg'")
    validateNs(root)
    collectDefs(root)
    parseViewBox(root)
    let vp = SvgViewport(vbX, vbY, vbW, vbH)
    let st = ResolveStyle(root, SvgStyle.Default, vp)
    let node = ParsedSvgNode{ Transform: xfAttr(root), Opacity: st.LocalOpacity, LocalColor: st.LocalColor }
    nodes.Add(node)
    if !st.DisplayNone { for c in root.Elements() { parseChild(c, node, st, vp, 1) } }
    ApplyClip(node, st.ClipPath, root, vp, st.FontSize)
    need(nodes.Count <= MaxNodes, root, "node limit")
    return buildAsset()
  }

  private func collectDefs(root XElement) {
    for el in root.DescendantsAndSelf() {
      validateNs(el)
      let name = LocalName(el)
      if let id = attr(el, "id") {
        need(id.Length > 0 && !defs.ContainsKey(id), el, "invalid id")
        need(defs.Count < 65536, el, "definition count exceeds 65536")
        defs.Add(id, el)
      }
      need(name is not("style" or "script" or "filter" or "mask" or "foreignObject" or "image"
        or "pattern" or "animateMotion" or "animateColor" or "set" or "mpath"), el, "unsupported '$name'")
      if IsAnimEl(el) {
        let pn = if let p = el.Parent { LocalName(p) } else { "" }
        let ok = (pn == "g" || isShape(pn))
          && !el.Ancestors().Any((a XElement) -> isNonRenderDef(LocalName(a)))
        need(ok, el, "unattached animation '$name'")
      }
      for a in el.Attributes() {
        let an = a.Name.LocalName
        need(!startsI(an, "on") && an is not("filter" or "mask" or "externalResourcesRequired"),
          el, "bad attr '$an'")
        if an is "href" or "xlink:href" {
          let v = a.Value.Trim()
          need(v.StartsWith('#') && v.Length > 1, el, "external ref")
        }
      }
    }
  }

  private func parseViewBox(root XElement) {
    if let vb = attr(root, "viewBox") {
      let v = ParseNumberList(vb, root, "viewBox")
      need(v.Count == 4 && v[2] > 0.0 && v[3] > 0.0, root, "invalid viewBox")
      vbX = v[0]
      vbY = v[1]
      vbW = v[2]
      vbH = v[3]
      return
    }
    vbW = slen(root, "width", 0.0, 16.0)
    vbH = slen(root, "height", 0.0, 16.0)
    need(vbW > 0.0 && vbH > 0.0, root, "missing viewBox or size")
  }

  private func parseChild(el XElement, parent ParsedSvgNode, inh SvgStyle, vp SvgViewport, depth int32) {
    let name = LocalName(el)
    if (name is "defs" or "symbol") || isMeta(name) { return }
    need(depth < MaxRenderDepth, el, "node depth exceeds renderer limit $MaxRenderDepth")
    switch name {
      case "svg" { parseViewport(el, el, parent, inh, vp, depth, nil, nil) }
      case "use" { parseUse(el, parent, inh, vp, depth) }
      case "text" { parseText(el, parent, inh, vp) }
      case "g" {
        let st = ResolveStyle(el, inh, vp)
        if st.DisplayNone { return }
        let grp = addNode(parent, xfAttr(el), st, el)
        for c in el.Elements() {
          if IsAnimEl(c) { ParseAnimation(c, grp, vp, st.FontSize) }
          else { parseChild(c, grp, st, vp, depth + 1) }
        }
        ApplyClip(grp, st.ClipPath, el, vp, st.FontSize)
      }
      default {
        need(isShape(name), el, "unsupported '$name'")
        let st = ResolveStyle(el, inh, vp)
        if st.DisplayNone { return }
        let path = ParseGeometry(el, vp, st.FontSize, true)
        var hasAnim bool
        for c in el.Elements() {
          if IsAnimEl(c) { hasAnim = true }
          else { need(isMeta(LocalName(c)), c, "bad shape child") }
        }
        if path.IsEmpty && !hasAnim { return }
        let node = addNode(parent, xfAttr(el), st, el)
        if !path.IsEmpty { BuildShape(el, node, path, st) }
        ApplyClip(node, st.ClipPath, el, vp, st.FontSize)
        if hasAnim {
          for c in el.Elements() { if IsAnimEl(c) { ParseAnimation(c, node, vp, st.FontSize) } }
        }
      }
    }
  }

  private func parseUse(el XElement, parent ParsedSvgNode, inh SvgStyle, vp SvgViewport, depth int32) {
    let st = ResolveStyle(el, inh, vp)
    if st.DisplayNone { return }
    guard let href = GetHref(el) else { return }
    need(defs.TryGetValue(href, out var target), el, "missing '#$href'")
    let tn = LocalName(target)
    need(!isNonRenderDef(tn) && activeUse.Add(href), el, "use cycle '#$href'")
    try {
      let (x, y) = (slen(el, "x", vp.Width, st.FontSize), slen(el, "y", vp.Height, st.FontSize))
      let (baseT, isVp) = (xfAttr(el), tn is "symbol" or "svg")
      let xf = (!isVp && (x != 0.0 || y != 0.0)) ? baseT * SvgMatrix.Translate(x, y) : baseT
      let (wrap, cs) = (addNode(parent, xf, st, el), st.CloneForChild())
      if isVp { parseViewport(target, el, wrap, cs, vp, depth + 1, x, y) }
      else { parseChild(target, wrap, cs, vp, depth + 1) }
      ApplyClip(wrap, st.ClipPath, el, vp, st.FontSize)
    } finally { let _ = activeUse.Remove(href) }
  }

  private func parseViewport(target XElement, place XElement, parent ParsedSvgNode,
    inh SvgStyle, pvp SvgViewport, depth int32, ox float64?, oy float64?) {
    let st = ResolveStyle(target, inh, pvp)
    if st.DisplayNone { return }
    let x = ox ?? slen(place, "x", pvp.Width, st.FontSize)
    let y = oy ?? slen(place, "y", pvp.Height, st.FontSize)
    let w = ParseLength(attr(place, "width") ?? attr(target, "width") ?? "100%",
      pvp.Width, st.FontSize, place, "width")
    let h = ParseLength(attr(place, "height") ?? attr(target, "height") ?? "100%",
      pvp.Height, st.FontSize, place, "height")
    need(w >= 0.0 && h >= 0.0, place, "negative viewport")
    if w == 0.0 || h == 0.0 { return }
    var (childVp, vpMat, clip) = (SvgViewport(0.0, 0.0, w, h), SvgMatrix.Translate(x, y), (0.0, 0.0, w, h))
    if let vbText = attr(target, "viewBox") {
      let vb = ParseNumberList(vbText, target, "viewBox")
      need(vb.Count == 4 && vb[2] >= 0.0 && vb[3] >= 0.0, target, "invalid viewBox")
      if vb[2] == 0.0 || vb[3] == 0.0 { return }
      childVp = SvgViewport(vb[0], vb[1], vb[2], vb[3])
      vpMat = ViewportTransform(x, y, w, h, vb[0], vb[1], vb[2], vb[3],
        attr(target, "preserveAspectRatio") ?? "xMidYMid meet")
      let (ix, iy) = (vpMat.A != 0.0 ? 1.0 / vpMat.A : 0.0, vpMat.D != 0.0 ? 1.0 / vpMat.D : 0.0)
      clip = ((x - vpMat.E) * ix, (y - vpMat.F) * iy, w * ix, h * iy)
    }
    let auth = Object.ReferenceEquals(target, place) ? xfAttr(target) : SvgMatrix.Identity
    let grp = addNode(parent, auth * vpMat, st, target)
    if !st.OverflowVisible && clip.Item3 > 0.0 && clip.Item4 > 0.0 {
      let cp = makeRectPath(clip.Item1, clip.Item2, clip.Item3, clip.Item4)
      ReserveCurves(cp)
      grp.ClipPath = cp
      grp.ClipRule = FillRule.NonZero
    }
    for c in target.Elements() { parseChild(c, grp, st, childVp, depth + 1) }
    ApplyClip(grp, st.ClipPath, target, childVp, st.FontSize)
  }

  private func addNode(parent ParsedSvgNode, xf SvgMatrix, st SvgStyle, el XElement) ParsedSvgNode {
    need(nodes.Count < MaxNodes, el, "node limit")
    let n = ParsedSvgNode{
      Transform: xf, Opacity: st.LocalOpacity, LocalColor: st.LocalColor, Index: nodes.Count
    }
    nodes.Add(n)
    parent.Children.Add(n)
    return n
  }

  private func ParseGeometry(el XElement, vp SvgViewport, fs float64, allowEmpty bool) SvgPathData ->
    switch LocalName(el) {
      case "path": {
        if let raw = attr(el, "d") && !blank(raw) { SvgPathParser.Parse(raw, li(el), allowEmpty) }
        else if allowEmpty { SvgPathData() } else { throw Fail(el, "path requires d") }
      }
      case "rect": parseRect(el, vp, fs)
      case "circle": parseEllipse(el, true, vp, fs)
      case "ellipse": parseEllipse(el, false, vp, fs)
      case "line": addLines([]SvgPoint{
        pt(slen(el, "x1", vp.Width, fs), slen(el, "y1", vp.Height, fs)),
        pt(slen(el, "x2", vp.Width, fs), slen(el, "y2", vp.Height, fs))
      }, false)
      case "polyline": parsePoly(el, false)
      case "polygon": parsePoly(el, true)
      default: throw Fail(el, "not geometry")
    }

  private func parseText(el XElement, parent ParsedSvgNode, inh SvgStyle, vp SvgViewport) {
    let st = ResolveStyle(el, inh, vp)
    if st.DisplayNone { return }
    let bx = slen(el, "x", vp.Width, st.FontSize) + slen(el, "dx", vp.Width, st.FontSize)
    let by = slen(el, "y", vp.Height, st.FontSize) + slen(el, "dy", vp.Height, st.FontSize)
    let (preserve, spans) = (preserveSpace(el), List[VectorTextSpan]())
    let extra = List[(XElement, SvgStyle, float64, float64, string)]()
    var (hasStyled, curX, curY) = (false, bx, by)
    for child in el.Nodes() {
      if let tp = child as XText {
        let s = normText(tp.Value, preserve)
        if s.Length > 0 { spans.Add(makeSpan(s, st, el)) }
      } else if let ce = child as XElement {
        let cn = LocalName(ce)
        if isMeta(cn) { continue }
        need(cn == "tspan", ce, "bad text child '$cn'")
        let ss = ResolveStyle(ce, st, vp)
        if ss.DisplayNone { continue }
        let txt = normText(ce.Value, preserve || preserveSpace(ce))
        let (xa, ya, dxa, dya) = (attr(ce, "x"), attr(ce, "y"), attr(ce, "dx"), attr(ce, "dy"))
        if xa != nil || ya != nil || dxa != nil || dya != nil {
          curX = (xa != nil ? ParseLength(xa, vp.Width, ss.FontSize, ce, "x") : curX)
            + (dxa != nil ? ParseLength(dxa, vp.Width, ss.FontSize, ce, "dx") : 0.0)
          curY = (ya != nil ? ParseLength(ya, vp.Height, ss.FontSize, ce, "y") : curY)
            + (dya != nil ? ParseLength(dya, vp.Height, ss.FontSize, ce, "dy") : 0.0)
          if txt.Length > 0 { extra.Add((ce, ss, curX, curY, txt)) }
        } else if txt.Length > 0 {
          hasStyled = true
          spans.Add(makeSpan(txt, ss, ce))
        }
      }
    }
    if spans.Count == 0 && extra.Count == 0 { return }
    let primary = addNode(parent, xfAttr(el), st, el)
    if spans.Count > 0 {
      let joined = spans.Count == 1 ? spans[0].Content
        : string.Concat(spans.Select((sp VectorTextSpan) -> sp.Content))
      primary.Text = makeText(bx, by, st, joined, hasStyled ? spans.ToArray() : nil, el)
    }
    for (ce, ss, sx, sy, txt) in extra {
      addNode(primary, SvgMatrix.Identity, ss, ce).Text = makeText(sx, sy, ss, txt, nil, ce)
    }
    ApplyClip(primary, st.ClipPath, el, vp, st.FontSize)
  }

  private func makeText(x float64, y float64, s SvgStyle, txt string,
    spans ([]VectorTextSpan)?, owner XElement) VectorText {
    let (fill, sw, sc) = textPaint(s, owner)
    return VectorText(x, y, s.TextAnchor, s.DominantBaseline, s.FontFamily, s.FontSize, s.FontWeight,
      s.FontStyle, s.LetterSpacing, s.TextDecoration, fill, sw, sc, txt, spans)
  }

  private func makeSpan(content string, s SvgStyle, owner XElement) VectorTextSpan {
    let (fill, sw, sc) = textPaint(s, owner)
    return VectorTextSpan(content, s.FontFamily, s.FontSize, s.FontWeight, s.FontStyle,
      s.LetterSpacing, s.TextDecoration, fill, sw, sc)
  }

  private func textPaint(s SvgStyle, owner XElement) (Paint?, float64, Color) {
    let fill = ParsePaint(s.Fill, s.FillOpacity, SvgBounds.Empty, owner)
    if let raw = s.Stroke && !IsNone(raw) {
      if let sp = ParsePaint(raw, s.StrokeOpacity, SvgBounds.Empty, owner) && sp.Gradient == nil {
        return (fill, s.StrokeWidth, sp.IsCurrentColor ? (s.LocalColor ?? Color.Black) : sp.Color)
      }
    }
    return (fill, 0.0, Color.Transparent)
  }

  private func buildAsset() VectorAsset {
    let (ordered, q) = (List[ParsedSvgNode](nodes.Count), Queue[ParsedSvgNode](nodes.Count))
    q.Enqueue(nodes[0])
    while q.Count > 0 {
      let n = q.Dequeue()
      n.Index = ordered.Count
      ordered.Add(n)
      for c in n.Children { q.Enqueue(c) }
    }
    if ordered.Count != nodes.Count { throw SvgParseException("disconnected SVG tree") }
    let roots = []VectorNode{ buildVectorNode(nodes[0]) }
    if aTracks.Count == 0 { return VectorAsset(vbX, vbY, vbW, vbH, roots, trustedNormalized: true) }
    let arr = [ordered.Count]VectorAnimationNode
    for i in 0 ... ordered.Count {
      let n = ordered[i]
      let pi = if let f = n.Fill { addAnimPaint(f, n.Tracks[3]) } else { Missing }
      let si = if let s = n.Stroke { addAnimStroke(s, n.Tracks[4], n.Tracks[5]) } else { Missing }
      arr[i] = VectorAnimationNode(pi, si, n.Tracks[0], n.Tracks[1], n.Tracks[2])
    }
    return VectorAsset(vbX, vbY, vbW, vbH, roots, VectorAssetAnimation(arr, aPaints.ToArray(),
      aStrokes.ToArray(), aTracks.ToArray(), aKfs.ToArray(), mCurves.ToArray(), aDashes.ToArray()),
      trustedNormalized: true)
  }

  private func buildVectorNode(n ParsedSvgNode) VectorNode {
    let kids = n.Children.Count == 0 ? Array.Empty[VectorNode]() : [n.Children.Count]VectorNode
    for i in 0 ... kids.Length { kids[i] = buildVectorNode(n.Children[i]) }
    let t = n.Transform
    let xf = t.IsIdentity ? Transform{}
      : VectorAssetAnimation.MatrixTransform(F32(t.A), F32(t.C), F32(t.B), F32(t.D), F32(t.E), F32(t.F))
    let st = VectorNodeStyle{
      Key: "node-${n.Index}", Fill: n.Fill, Stroke: n.Stroke, Transform: xf, Opacity: n.Opacity,
      ClipPath: n.ClipPath?.ToVectorPath(0.0, 0.0, vbW, vbH) ?? VectorPath.Empty,
      FillRule: n.FillRule, ClipPathFillRule: n.ClipRule
    }
    return VectorNode(n.PathData?.ToVectorPath(0.0, 0.0, vbW, vbH) ?? VectorPath.Empty,
      st, kids, n.LocalColor, n.Text, trustedChildren: true)
  }

  private func addAnimPaint(paint Paint, track uint32) uint32 {
    if aPaints.Count >= 65536 { throw SvgParseException("paint limit") }
    let kind = if paint.Gradient is VectorLinearGradient { VectorPaintKind.LinearGradient }
      else if paint.Gradient is VectorRadialGradient { VectorPaintKind.RadialGradient }
      else { VectorPaintKind.Solid }
    aPaints.Add(VectorAnimationPaint(kind, track))
    return uint32(aPaints.Count - 1)
  }

  private func addAnimStroke(s Stroke, colTrack uint32, propTrack uint32) uint32 {
    if aStrokes.Count >= 65536 { throw SvgParseException("stroke limit") }
    let (start, count) = (aDashes.Count, s.Dashes?.Count ?? 0)
    if let dashes = s.Dashes { for d in dashes { aDashes.Add(F32(d)) } }
    aStrokes.Add(VectorAnimationStroke(F32(s.Width), F32(s.MiterLimit), s.Cap, s.Join,
      F32(s.DashOffset), addAnimPaint(s.Paint, colTrack), propTrack, uint32(start), uint32(count)))
    return uint32(aStrokes.Count - 1)
  }

  private func ReserveCurves(path SvgPathData) {
    if path.CurveCount > MaxCurves - resCurves { throw SvgParseException("curve limit") }
    resCurves += path.CurveCount
  }

  shared {
    private const MaxInputBytes int32 = 16 * 1024 * 1024
    private const MaxNodes int32 = 65536
    private const MaxTotalDash int32 = 262144
    internal const MaxCurves int32 = 262144
    private const MaxRenderDepth int32 = 1024
    private const Missing uint32 = VectorAnimationFlags.MissingIndex

    private func hasAttr(el XElement, name string) bool -> el.Attribute(name) != nil
    private func blank(s string?) bool -> string.IsNullOrWhiteSpace(s)
    private func fin(v float64) bool -> Double.IsFinite(v)
    private func li(el XElement) IXmlLineInfo? -> cast[IXmlLineInfo](el)
    private func ieq(a string, b string) bool -> a.Equals(b, StringComparison.OrdinalIgnoreCase)
    private func startsI(a string, b string) bool -> a.StartsWith(b, StringComparison.OrdinalIgnoreCase)
    private func pt(x float64, y float64) SvgPoint -> SvgPoint(x, y)
    private func low(s string) string -> s.Trim().ToLowerInvariant()
    private func need(ok bool, el XElement, msg string) { if !ok { throw Fail(el, msg) } }
    private func attr(el XElement, name string) string? -> string?(el.Attribute(name))
    private func attrLow(el XElement, name string, def string = "") string -> low(attr(el, name) ?? def)
    private func LocalName(el XElement) string -> el.Name.LocalName
    private func isMeta(n string) bool -> n is "title" or "desc" or "metadata"
    private func isShape(n string) bool ->
      n is "path" or "rect" or "circle" or "ellipse" or "line" or "polyline" or "polygon"
    private func isNonRenderDef(n string) bool ->
      n is "defs" or "clipPath" or "linearGradient" or "radialGradient" or "stop"
    private func slen(el XElement, name string, basis float64, fs float64, def string = "0") float64 ->
      ParseLength(attr(el, name) ?? def, basis, fs, el, name)

    private func preserveSpace(el XElement) bool -> ieq(
      string?(el.Attribute(XName.Get("space", "http://www.w3.org/XML/1998/namespace"))) ?? "", "preserve")

    private func normText(raw string, preserve bool) string {
      if raw.Length == 0 { return "" }
      if preserve { return raw.Replace('\r', ' ').Replace('\n', ' ').Replace('\t', ' ') }
      let sb = StringBuilder(raw.Length)
      var sp = true
      for ch in raw {
        if ch is '\r' or '\n' or '\t' or ' ' {
          if !sp { sb.Append(' ') }
          sp = true
        } else {
          sb.Append(ch)
          sp = false
        }
      }
      if sb.Length > 0 && sb[sb.Length - 1] == ' ' { sb.Length = sb.Length - 1 }
      return sb.ToString()
    }

    private func addLines(pts []SvgPoint, close bool) SvgPathData {
      let path = SvgPathData()
      for i in 1 ... pts.Length { path.AddLine(pts[i - 1], pts[i]) }
      if close { path.AddLine(pts[pts.Length - 1], pts[0]) }
      path.FinishContour(0, close)
      return path
    }

    private func makeRectPath(x float64, y float64, w float64, h float64) SvgPathData ->
      addLines([]SvgPoint{ pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h) }, true)

    private func addOval(x0 float64, y0 float64, x1 float64, y1 float64,
      rx float64, ry float64, lines bool) SvgPathData {
      let (p, kx, ky) = (SvgPathData(), 0.5522847498307936 * rx, 0.5522847498307936 * ry)
      let (l, r, t, b) = (x0 - rx, x1 + rx, y0 - ry, y1 + ry)
      if lines { p.AddLine(pt(x0, t), pt(x1, t)) }
      p.AddCubic(pt(x1, t), pt(x1 + kx, t), pt(r, y0 - ky), pt(r, y0))
      if lines { p.AddLine(pt(r, y0), pt(r, y1)) }
      p.AddCubic(pt(r, y1), pt(r, y1 + ky), pt(x1 + kx, b), pt(x1, b))
      if lines { p.AddLine(pt(x1, b), pt(x0, b)) }
      p.AddCubic(pt(x0, b), pt(x0 - kx, b), pt(l, y1 + ky), pt(l, y1))
      if lines { p.AddLine(pt(l, y1), pt(l, y0)) }
      p.AddCubic(pt(l, y0), pt(l, y0 - ky), pt(x0 - kx, t), pt(x0, t))
      p.FinishContour(0, true)
      return p
    }

    private func parsePoly(el XElement, close bool) SvgPathData {
      let raw = attr(el, "points") ?? ""
      if blank(raw) { return SvgPathData() }
      let v = ParseNumberList(raw, el, "points")
      if v.Count == 0 { return SvgPathData() }
      need(v.Count >= 4 && v.Count % 2 == 0, el, "points require pairs")
      let pts = [v.Count / 2]SvgPoint
      for i in 0 ... pts.Length { pts[i] = pt(v[i * 2], v[i * 2 + 1]) }
      return addLines(pts, close)
    }

    private func parseRect(el XElement, vp SvgViewport, fs float64) SvgPathData {
      let (x, y) = (slen(el, "x", vp.Width, fs), slen(el, "y", vp.Height, fs))
      let (w, h) = (slen(el, "width", vp.Width, fs), slen(el, "height", vp.Height, fs))
      need(w >= 0.0 && h >= 0.0, el, "negative rect size")
      if w == 0.0 || h == 0.0 { return SvgPathData() }
      var (rx, ry) = (slen(el, "rx", vp.Width, fs), slen(el, "ry", vp.Height, fs))
      need(rx >= 0.0 && ry >= 0.0, el, "negative rect radius")
      if rx == 0.0 { rx = ry }
      if ry == 0.0 { ry = rx }
      rx = Math.Min(rx, w * 0.5)
      ry = Math.Min(ry, h * 0.5)
      return rx == 0.0 && ry == 0.0 ? makeRectPath(x, y, w, h)
        : addOval(x + rx, y + ry, x + w - rx, y + h - ry, rx, ry, true)
    }

    private func parseEllipse(el XElement, circle bool, vp SvgViewport, fs float64) SvgPathData {
      let (cx, cy) = (slen(el, "cx", vp.Width, fs), slen(el, "cy", vp.Height, fs))
      let rx = circle ? slen(el, "r", vp.Diagonal, fs) : slen(el, "rx", vp.Width, fs)
      let ry = circle ? rx : slen(el, "ry", vp.Height, fs)
      need(rx >= 0.0 && ry >= 0.0, el, "negative ellipse radius")
      return rx == 0.0 || ry == 0.0 ? SvgPathData() : addOval(cx, cy, cx, cy, rx, ry, false)
    }

    internal func LoadFile(path string) VectorAsset {
      if blank(path) { throw SvgParseException("empty path") }
      try {
        using let s = File.OpenRead(path)
        return LoadStream(s, path)
      } catch (e Exception) when e is IOException || e is UnauthorizedAccessException
        || e is ArgumentException || e is NotSupportedException || e is SecurityException {
        throw SvgParseException("cannot read '$path': ${e.Message}", e)
      }
    }

    internal func ParseText(text string?) VectorAsset {
      if text == nil { throw SvgParseException("null text") }
      if Encoding.UTF8.GetByteCount(text) > MaxInputBytes {
        throw SvgParseException("SVG input exceeds $MaxInputBytes bytes")
      }
      return parseXml(() -> XmlReader.Create(StringReader(text), xmlSettings(), "<string>"), "<string>")
    }

    internal func LoadStream(stream Stream?, sourceName string) VectorAsset {
      let src = blank(sourceName) ? "<stream>" : sourceName
      if stream == nil { throw SvgParseException("null stream") }
      try {
        let b = BoundedInput.ReadAll(stream, MaxInputBytes, "SVG input")
        return parseXml(() -> XmlReader.Create(MemoryStream(b, writable: false), xmlSettings(), src), src)
      } catch (SvgParseException) { rethrow }
        catch (e Exception) when e is IOException || e is InvalidDataException
          || e is UnauthorizedAccessException || e is ObjectDisposedException || e is NotSupportedException {
        throw SvgParseException("cannot read '$src': ${e.Message}", e)
      }
    }

    private func parseXml(openReader () -> XmlReader, sourceName string) VectorAsset {
      try {
        using let dr = openReader()
        while dr.Read() {
          if dr.NodeType == XmlNodeType.Element && dr.Depth >= MaxRenderDepth {
            throw FailInfo(cast[IXmlLineInfo](dr), "node depth exceeds renderer limit $MaxRenderDepth")
          }
        }
        using let r = openReader()
        let root = XDocument.Load(r, LoadOptions.SetLineInfo).Root ?? throw SvgParseException("no root")
        return SvgParser().Parse(root)
      } catch (SvgParseException) { rethrow }
        catch (e XmlException) {
          throw SvgParseException("XML line ${e.LineNumber}, column ${e.LinePosition}: ${e.Message}", e)
        } catch (e Exception) { throw SvgParseException("$sourceName: ${e.Message}", e) }
    }

    private func xmlSettings() XmlReaderSettings -> XmlReaderSettings{
      DtdProcessing: DtdProcessing.Prohibit, XmlResolver: nil, MaxCharactersInDocument: 32 * 1024 * 1024,
      MaxCharactersFromEntities: 0, IgnoreComments: true, IgnoreWhitespace: false, CloseInput: true
    }

    private func validateNs(el XElement) {
      let ns = el.Name.Namespace
      need(ns == XNamespace.None || ns == "http://www.w3.org/2000/svg", el, "bad namespace")
    }

    private func F32(v float64) float32 {
      let r = float32(v)
      if !Single.IsFinite(r) { throw SvgParseException("float32 overflow") }
      return r
    }

    internal func Fail(el XElement, msg string) SvgParseException -> FailInfo(li(el), msg)

    internal func FailInfo(info IXmlLineInfo?, msg string) SvgParseException ->
      if let i = info && i.HasLineInfo() {
        SvgParseException("line ${i.LineNumber}, column ${i.LinePosition}: $msg")
      } else { SvgParseException(msg) }
  }
}
