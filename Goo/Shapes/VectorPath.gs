package Goo

import System
import System.Collections.Generic

internal enum VectorPathCommandKind { MoveTo; LineTo; QuadraticTo; CubicTo; ArcTo; Close }

internal data struct VectorPathCommand(
  Kind VectorPathCommandKind, X1 float64 = 0.0, Y1 float64 = 0.0,
  X2 float64 = 0.0, Y2 float64 = 0.0, X3 float64 = 0.0, Y3 float64 = 0.0,
  RadiusX float64 = 0.0, RadiusY float64 = 0.0, RotationDegrees float64 = 0.0,
  LargeArc bool = false, SweepClockwise bool = false
) { }

internal func vpM(x float64, y float64) VectorPathCommand -> VectorPathCommand(VectorPathCommandKind.MoveTo, x, y)
internal func vpL(x float64, y float64) VectorPathCommand -> VectorPathCommand(VectorPathCommandKind.LineTo, x, y)
internal func vpQ(cx float64, cy float64, x float64, y float64) VectorPathCommand ->
  VectorPathCommand(VectorPathCommandKind.QuadraticTo, cx, cy, x, y)
internal func vpC(
  x1 float64, y1 float64, x2 float64, y2 float64, x3 float64, y3 float64
) VectorPathCommand -> VectorPathCommand(VectorPathCommandKind.CubicTo, x1, y1, x2, y2, x3, y3)
internal func vpA(
  x float64, y float64, rx float64, ry float64, large bool, sweep bool, rot float64 = 0.0
) VectorPathCommand -> VectorPathCommand(
  VectorPathCommandKind.ArcTo, x, y, RadiusX: rx, RadiusY: ry,
  RotationDegrees: rot, LargeArc: large, SweepClockwise: sweep)
internal func vpZ() VectorPathCommand -> VectorPathCommand(VectorPathCommandKind.Close)

internal class VectorPathData {
  internal var cmds ([]VectorPathCommand)?
  internal var hash uint64
  internal var closed bool
  internal var ViewBoxX float64
  internal var ViewBoxY float64
  internal var StoredWidth float64
  internal var StoredHeight float64
  internal var quads ([]PathQuadratic)?
  internal var contours ([]PathContour)?
  internal var NormalizedOwner VectorPathNormalizedOwner?
  internal var CurveSource VectorPathData?
  internal var BandEncoding PathBandEncoding?
  internal var CachedGeometry PathGeometry?
  internal var CachedStrokeEntries List[PathStrokeEntry]?
  internal var CachedStrokeSource PathStrokeSource?
  internal var CachedRoundedEntries List[PathRoundedEntry]?
  internal var CachedStrokeHitSource ShapeStrokeHitSource?

  internal prop Hash uint64 { get -> if let o = NormalizedOwner { o.ContentHash } else { hash } }
  internal prop HasClosedContour bool { get -> if let o = NormalizedOwner { o.HasClosedContour } else { closed } }
  internal prop GeometryRevision uint64 { get -> if let o = NormalizedOwner { o.GeometryRevision } else { 1uL } }
  internal prop NormalizedQuadratics ([]PathQuadratic)? { get -> NormalizedOwner?.Quadratics ?? quads }
  internal prop NormalizedContours ([]PathContour)? { get -> NormalizedOwner?.Contours ?? contours }

  internal prop Commands []VectorPathCommand {
    get {
      if NormalizedOwner != nil { return []VectorPathCommand{} }
      if let existing = cmds { return existing }
      guard let qs = NormalizedQuadratics, let cs = NormalizedContours else {
        return []VectorPathCommand{}
      }
      let out = List[VectorPathCommand]()
      for c in cs {
        if c.End <= c.Start { continue }
        let f = qs[c.Start]
        out.Add(vpM(float64(f.X0), float64(f.Y0)))
        for i in c.Start ... c.End {
          let q = qs[i]
          let (x1, y1) = (float64(q.X1), float64(q.Y1))
          let lin = PathCurves.IsLinearQuadratic(
            float64(q.X0), float64(q.Y0), float64(q.CX), float64(q.CY), x1, y1)
          out.Add(lin ? vpL(x1, y1) : vpQ(float64(q.CX), float64(q.CY), x1, y1))
        }
        if c.Closed { out.Add(vpZ()) }
      }
      let arr = out.ToArray()
      cmds = arr
      return arr
    }
  }

  internal prop CommandCount int32 {
    get {
      if let existing = cmds { return existing.Length }
      guard let cs = NormalizedContours && NormalizedQuadratics != nil else { return 0 }
      var n = 0
      for c in cs { if c.End > c.Start { n += 1 + c.End - c.Start + (c.Closed ? 1 : 0) } }
      return n
    }
  }

  public override func Equals(obj object?) bool -> obj is VectorPathData other && equalsData(other)
  public override func GetHashCode() int32 -> int32((Hash ^ (Hash >> 32)) & 2147483647uL)

  private func equalsData(o VectorPathData) bool {
    if Object.ReferenceEquals(this, o) { return true }
    if Hash != o.Hash || ViewBoxX != o.ViewBoxX || ViewBoxY != o.ViewBoxY
      || StoredWidth != o.StoredWidth || StoredHeight != o.StoredHeight { return false }
    if let lo = NormalizedOwner, let ro = o.NormalizedOwner { return lo.ContentEquals(ro) }
    guard let lq = NormalizedQuadratics, let lc = NormalizedContours else {
      if o.NormalizedQuadratics != nil || CommandCount != o.CommandCount { return false }
      let (a, b) = (Commands, o.Commands)
      for i in 0 ... a.Length { if !a[i].Equals(b[i]) { return false } }
      return true
    }
    guard let rq = o.NormalizedQuadratics, let rc = o.NormalizedContours else { return false }
    let qn = if let lo = NormalizedOwner { lo.QuadraticCount } else { lq.Length }
    let cn = if let lo = NormalizedOwner { lo.ContourCount } else { lc.Length }
    let rqn = if let ro = o.NormalizedOwner { ro.QuadraticCount } else { rq.Length }
    let rcn = if let ro = o.NormalizedOwner { ro.ContourCount } else { rc.Length }
    if qn != rqn || cn != rcn { return false }
    for i in 0 ... qn { if !lq[i].ContentEquals(rq[i]) { return false } }
    for i in 0 ... cn { if !lc[i].ContentEquals(rc[i]) { return false } }
    return true
  }
}

/// Represents an immutable vector path in a top-left coordinate system.
/// Coordinates increase rightward on x and downward on y.
public struct VectorPath : IEquatable[VectorPath], ISpanParsable[VectorPath] {
  internal let payload VectorPathData?

  /// Tests whether another path has the same content.
  public func Equals(other VectorPath) bool -> Object.Equals(payload, other.payload)

  /// Tests whether an object is a path with the same content.
  public override func Equals(value object?) bool -> value is VectorPath other && Equals(other)

  /// Gets the content hash code.
  public override func GetHashCode() int32 -> payload?.GetHashCode() ?? 0

  /// Gets the view-box left coordinate.
  public prop ViewBoxX float64 { get -> if let d = payload { d.ViewBoxX } else { 0.0 } }
  /// Gets the view-box top coordinate.
  public prop ViewBoxY float64 { get -> if let d = payload { d.ViewBoxY } else { 0.0 } }
  /// Gets the view-box width.
  public prop ViewBoxWidth float64 {
    get -> if let d = payload && d.StoredWidth != 0.0 { d.StoredWidth } else { 1.0 }
  }
  /// Gets the view-box height.
  public prop ViewBoxHeight float64 {
    get -> if let d = payload && d.StoredHeight != 0.0 { d.StoredHeight } else { 1.0 }
  }

  internal prop CommandCount int32 { get -> if let p = payload { p.CommandCount } else { 0 } }
  internal prop Hash uint64 { get -> if let p = payload { p.Hash } else { 0uL } }
  internal prop GeometryRevision uint64 { get -> if let p = payload { p.GeometryRevision } else { 1uL } }
  internal prop NormalizedOwner VectorPathNormalizedOwner? { get -> payload?.NormalizedOwner }
  internal prop HasClosedContour bool { get -> if let p = payload { p.HasClosedContour } else { false } }

  internal func UpdateNormalized(
    quadratics []PathQuadratic, quadraticCount int32, contours []PathContour, contourCount int32
  ) bool {
    guard let p = payload, let o = p.NormalizedOwner else { return false }
    return o.Update(quadratics, quadraticCount, contours, contourCount)
  }

  shared {
    /// Parses SVG path data using its tight geometry bounds as the view box.
    /// Parse once outside Build and retain the result.
    /// @param data The SVG path commands.
    /// @returns The immutable vector path.
    /// @exception ArgumentNullException when data is nil.
    /// @exception SvgParseException when path data is invalid. Invalid input numbers report their UTF-16 scanner position.
    public func Parse(data string) VectorPath {
      ArgumentNullException.ThrowIfNull(data, paramName: "data")
      let p = SvgPathParser.Parse(data, nil)
      let b = p.Bounds()
      return p.ToVectorPath(b.MinX, b.MinY,
        b.MaxX > b.MinX ? b.MaxX - b.MinX : 1.0, b.MaxY > b.MinY ? b.MaxY - b.MinY : 1.0)
    }

    /// Parses SVG path data in an origin-anchored view box of the specified size.
    /// Parse once outside Build and retain the result.
    /// @param data The SVG path commands.
    /// @param width The positive finite view-box width.
    /// @param height The positive finite view-box height.
    /// @returns The immutable vector path.
    /// @exception ArgumentNullException when data is nil.
    /// @exception SvgParseException when path data or view box is invalid.
    public func Parse(data string, width float64, height float64) VectorPath ->
      Parse(data, ElementRect{Width: width, Height: height})

    /// Parses SVG path data in the supplied view box.
    /// Parse once outside Build and retain the result.
    /// @param data The SVG path commands.
    /// @param viewBox The finite view box with positive width and height.
    /// @returns The immutable vector path.
    /// @exception SvgParseException when path data is invalid. Invalid input numbers report their UTF-16 scanner position.
    public func Parse(data string, viewBox ElementRect) VectorPath {
      ArgumentNullException.ThrowIfNull(data, paramName: "data")
      let p = SvgPathParser.Parse(data, nil)
      try {
        validateBox(viewBox.X, viewBox.Y, viewBox.Width, viewBox.Height)
        return p.ToVectorPath(viewBox.X, viewBox.Y, viewBox.Width, viewBox.Height)
      } catch (e ArgumentOutOfRangeException) { throw SvgParseException(e.Message, e) }
    }

    /// Parses SVG path data using its tight geometry bounds as the view box.
    /// Parse once outside Build and retain the result.
    /// @param data The SVG path commands.
    /// @returns The immutable vector path.
    /// @exception ArgumentNullException when data is nil.
    /// @exception SvgParseException when path data is invalid. Invalid input numbers report their UTF-16 scanner position.
    public func Parse(data ReadOnlySpan[char]) VectorPath -> Parse(data.ToString())

    /// Tries to parse SVG path data using its tight geometry bounds as the view box.
    /// @param data The SVG path commands.
    /// @param result The parsed path on success, or None on failure.
    /// @returns True when data parsed as a valid path, otherwise false.
    public func TryParse(data string?, out result VectorPath) bool ->
      tryParse(data, s -> Parse(s), out result)

    /// Tries to parse SVG path data from a character span using its tight geometry bounds as the view box.
    /// @param data The SVG path commands.
    /// @param result The parsed path on success, or None on failure.
    /// @returns True when data parsed as a valid path, otherwise false.
    public func TryParse(data ReadOnlySpan[char], out result VectorPath) bool ->
      TryParse(data.ToString(), out result)

    /// Tries to parse SVG path data in an origin-anchored view box of the specified size.
    /// @param data The SVG path commands.
    /// @param width The positive finite view-box width.
    /// @param height The positive finite view-box height.
    /// @param result The parsed path on success, or None on failure.
    /// @returns True when data and view box are valid, otherwise false.
    public func TryParse(data string?, width float64, height float64, out result VectorPath) bool ->
      tryParse(data, s -> Parse(s, width, height), out result)

    private func tryParse(data string?, parse (string) -> VectorPath, out result VectorPath) bool {
      result = None
      if data == nil { return false }
      try {
        result = parse(data)
        return true
      } catch (SvgParseException) { return false }
    }

    func (IParsable[VectorPath]) Parse(s string, p IFormatProvider?) VectorPath -> Parse(s)
    func (ISpanParsable[VectorPath]) Parse(s ReadOnlySpan[char], p IFormatProvider?) VectorPath -> Parse(s)
    func (IParsable[VectorPath]) TryParse(s string?, p IFormatProvider?, out r VectorPath) bool ->
      TryParse(s, out r)
    func (ISpanParsable[VectorPath]) TryParse(
      s ReadOnlySpan[char], p IFormatProvider?, out r VectorPath
    ) bool -> TryParse(s, out r)

    private func chk(ok bool, name string) { if !ok { throw ArgumentOutOfRangeException(name) } }

    /// Creates a unit circle path in a [0, 1] x [0, 1] view box.
    public func Circle() VectorPath -> unitCircle

    /// Creates a rectangle path with optional corner radius.
    public func Rect(width float64 = 1.0, height float64 = 1.0, radius float64 = 0.0) VectorPath {
      validateBox(0.0, 0.0, width, height)
      chk(Double.IsFinite(radius) && radius >= 0.0, "radius")
      return build(width, height, c -> appendRectCommands(c, 0.0, 0.0, width, height, radius))
    }

    /// Creates a regular polygon path inscribed in a [0, 1] x [0, 1] view box.
    public func Polygon(sides int32, rotationDegrees float64 = -90.0) VectorPath {
      chk(sides >= 3, "sides")
      chk(Double.IsFinite(rotationDegrees), "rotationDegrees")
      return build(1.0, 1.0, c -> appendRadial(c, 0.5, 0.5, 0.5, 0.5, sides, rotationDegrees))
    }

    /// Creates a star path inscribed in a [0, 1] x [0, 1] view box.
    public func Star(
      points int32, innerRatio float64 = 0.5, rotationDegrees float64 = -90.0
    ) VectorPath {
      chk(points >= 2, "points")
      chk(Double.IsFinite(innerRatio) && innerRatio > 0.0 && innerRatio < 1.0, "innerRatio")
      chk(Double.IsFinite(rotationDegrees), "rotationDegrees")
      return build(1.0, 1.0,
        c -> appendRadial(c, 0.5, 0.5, 0.5, 0.5 * innerRatio, points * 2, rotationDegrees))
    }

    /// Creates a straight line segment path.
    public func Line(x1 float64, y1 float64, x2 float64, y2 float64) VectorPath {
      chk(Double.IsFinite(x1) && Double.IsFinite(y1) && Double.IsFinite(x2) && Double.IsFinite(y2), "x1")
      return Create([]VectorPathCommand{vpM(x1, y1), vpL(x2, y2)}, Math.Min(x1, x2), Math.Min(y1, y2),
        Math.Max(1.0, Math.Abs(x2 - x1)), Math.Max(1.0, Math.Abs(y2 - y1)))
    }

    private let unitCircle VectorPath = build(1.0, 1.0, c -> appendEllipseCommands(c, 0.5, 0.5, 0.5, 0.5))

    internal func build(w float64, h float64, fill (List[VectorPathCommand]) -> void) VectorPath {
      let cmds = List[VectorPathCommand]()
      fill(cmds)
      return Create(cmds.ToArray(), 0.0, 0.0, w, h)
    }

    internal func appendEllipseCommands(
      cmds List[VectorPathCommand], cx float64, cy float64, rx float64, ry float64, cw bool = true
    ) -> cmds.AddRange([]VectorPathCommand{
      vpM(cx - rx, cy), vpA(cx + rx, cy, rx, ry, false, cw), vpA(cx - rx, cy, rx, ry, false, cw), vpZ(),
    })

    internal func appendRectCommands(
      cmds List[VectorPathCommand], x float64, y float64, w float64, h float64, radius float64
    ) {
      let (r, x2, y2) = (Math.Min(Math.Max(0.0, radius), Math.Min(w, h) * 0.5), x + w, y + h)
      if r <= 0.0 {
        cmds.AddRange([]VectorPathCommand{vpM(x, y), vpL(x2, y), vpL(x2, y2), vpL(x, y2), vpZ()})
        return
      }
      let k = r * 0.5522847498307936
      cmds.AddRange([]VectorPathCommand{
        vpM(x + r, y), vpL(x2 - r, y), vpC(x2 - r + k, y, x2, y + r - k, x2, y + r),
        vpL(x2, y2 - r), vpC(x2, y2 - r + k, x2 - r + k, y2, x2 - r, y2),
        vpL(x + r, y2), vpC(x + r - k, y2, x, y2 - r + k, x, y2 - r),
        vpL(x, y + r), vpC(x, y + r - k, x + r - k, y, x + r, y), vpZ(),
      })
    }

    internal func appendArcCommands(
      cmds List[VectorPathCommand], cx float64, cy float64, r float64,
      startAngle float64, sweepAngle float64, asPie bool
    ) {
      if r <= 0.0 || Math.Abs(sweepAngle) < 0.000001 { return }
      if Math.Abs(sweepAngle) >= 360.0 {
        appendEllipseCommands(cmds, cx, cy, r, r)
        return
      }
      let (sr, er) = (startAngle * Math.PI / 180.0, (startAngle + sweepAngle) * Math.PI / 180.0)
      let (sx, sy) = (cx + r * Math.Cos(sr), cy + r * Math.Sin(sr))
      cmds.Add(vpM(asPie ? cx : sx, asPie ? cy : sy))
      if asPie { cmds.Add(vpL(sx, sy)) }
      cmds.Add(vpA(cx + r * Math.Cos(er), cy + r * Math.Sin(er), r, r,
        Math.Abs(sweepAngle) > 180.0, sweepAngle > 0.0))
      if asPie { cmds.Add(vpZ()) }
    }

    internal func appendRadial(
      cmds List[VectorPathCommand], cx float64, cy float64,
      r0 float64, r1 float64, count int32, rotDeg float64
    ) {
      let (step, baseRad) = (Math.PI * 2.0 / float64(count), rotDeg * Math.PI / 180.0)
      for i in 0 ... count {
        let (r, a) = ((i & 1) == 0 ? r0 : r1, baseRad + step * float64(i))
        let (px, py) = (cx + r * Math.Cos(a), cy + r * Math.Sin(a))
        cmds.Add(i == 0 ? vpM(px, py) : vpL(px, py))
      }
      cmds.Add(vpZ())
    }

    internal func Create(
      commands []VectorPathCommand, viewBoxX float64, viewBoxY float64,
      viewBoxWidth float64, viewBoxHeight float64
    ) VectorPath {
      let (sw, sh) = (viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth, viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight)
      if commands.Length == 0 && isUnit(viewBoxX, viewBoxY, sw, sh) { return VectorPath{} }
      var (closed, h) = (false, CoreSubShapeHash.Box(viewBoxX, viewBoxY, sw, sh))
      for c in commands {
        if c.Kind == VectorPathCommandKind.Close { closed = true }
        h = CoreSubShapeHash.Cmd(h, c)
      }
      return wrap(viewBoxX, viewBoxY, sw, sh, VectorPathData{cmds: commands, hash: h, closed: closed})
    }

    internal func CreateNormalizedTrusted(
      quadratics []PathQuadratic, contours []PathContour,
      viewBoxX float64, viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64,
      curveSource VectorPathData?, closed bool
    ) VectorPath {
      let (sw, sh) = (viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth, viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight)
      if quadratics.Length == 0 && contours.Length == 0 && isUnit(viewBoxX, viewBoxY, sw, sh) {
        return VectorPath{}
      }
      var h = CoreSubShapeHash.Box(viewBoxX, viewBoxY, sw, sh)
      for c in contours {
        if c.End <= c.Start { continue }
        let f = quadratics[c.Start]
        h = CoreSubShapeHash.Cmd(h, vpM(float64(f.X0), float64(f.Y0)))
        for i in c.Start ... c.End {
          let q = quadratics[i]
          h = CoreSubShapeHash.Cmd(h, vpQ(float64(q.CX), float64(q.CY), float64(q.X1), float64(q.Y1)))
        }
        if c.Closed { h = CoreSubShapeHash.Cmd(h, vpZ()) }
      }
      return wrap(viewBoxX, viewBoxY, sw, sh, VectorPathData{
        hash: h, closed: closed, quads: quadratics, contours: contours, CurveSource: curveSource,
      })
    }

    internal func CreateMutableNormalized(
      owner VectorPathNormalizedOwner, viewBoxX float64, viewBoxY float64,
      viewBoxWidth float64, viewBoxHeight float64
    ) VectorPath {
      ArgumentNullException.ThrowIfNull(owner)
      validateBox(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
      return wrap(viewBoxX, viewBoxY, viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth,
        viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight, VectorPathData{NormalizedOwner: owner})
    }

    private func isUnit(x float64, y float64, sw float64, sh float64) bool ->
      x == 0.0 && y == 0.0 && sw == 0.0 && sh == 0.0

    private func wrap(x float64, y float64, sw float64, sh float64, d VectorPathData) VectorPath {
      d.ViewBoxX = x
      d.ViewBoxY = y
      d.StoredWidth = sw
      d.StoredHeight = sh
      return VectorPath{payload: d}
    }

    internal func validateBox(x float64, y float64, w float64, h float64) ->
      chk(Double.IsFinite(x) && Double.IsFinite(y) && Double.IsFinite(w)
        && Double.IsFinite(h) && w > 0.0 && h > 0.0, "viewBox")

    /// Gets the path without a contour. As a clip it does not clip. A Shape with it draws nothing.
    public prop None VectorPath { get -> VectorPath{} }
  }
}

internal shared class CoreSubShapeHash {
  internal func Mix(h uint64, v uint64) uint64 -> (h ^ v) * 1099511628211uL
  internal func D(h uint64, v float64) uint64 ->
    Mix(h, uint64(BitConverter.DoubleToInt64Bits(v == 0.0 ? 0.0 : v)))
  internal func F(h uint64, v float32) uint64 ->
    Mix(h, uint64(BitConverter.SingleToUInt32Bits(v == 0.0F ? 0.0F : v)))
  internal func Box(x float64, y float64, w float64, h float64) uint64 ->
    D(D(D(D(14695981039346656037uL, x), y), w), h)
  internal func Cmd(h uint64, c VectorPathCommand) uint64 {
    var r = D(D(D(D(Mix(h, uint64(int32(c.Kind))), c.X1), c.Y1), c.X2), c.Y2)
    r = D(D(D(D(D(r, c.X3), c.Y3), c.RadiusX), c.RadiusY), c.RotationDegrees)
    return Mix(Mix(r, c.LargeArc ? 1uL : 0uL), c.SweepClockwise ? 1uL : 0uL)
  }
}

/// Tests whether two vector paths have equal content.
public func (left VectorPath) operator == (right VectorPath) bool -> left.Equals(right)

/// Tests whether two vector paths have different content.
public func (left VectorPath) operator != (right VectorPath) bool -> !left.Equals(right)
