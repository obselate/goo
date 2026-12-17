package Goo

import System
import System.Collections.Generic

internal enum VectorPathCommandKind {
    MoveTo;
    LineTo;
    QuadraticTo;
    CubicTo;
    ArcTo;
    Close
}

internal struct VectorPathCommand : IEquatable[VectorPathCommand] {
    internal var Kind VectorPathCommandKind
    internal var X1 float64
    internal var Y1 float64
    internal var X2 float64
    internal var Y2 float64
    internal var X3 float64
    internal var Y3 float64
    internal var RadiusX float64
    internal var RadiusY float64
    internal var RotationDegrees float64
    internal var LargeArc bool
    internal var SweepClockwise bool

    public func Equals(other VectorPathCommand) bool ->
    Kind == other.Kind && X1.Equals(other.X1) && Y1.Equals(other.Y1)
    && X2.Equals(other.X2) && Y2.Equals(other.Y2)
    && X3.Equals(other.X3) && Y3.Equals(other.Y3)
    && RadiusX.Equals(other.RadiusX) && RadiusY.Equals(other.RadiusY)
    && RotationDegrees.Equals(other.RotationDegrees)
    && LargeArc == other.LargeArc && SweepClockwise == other.SweepClockwise

    public override func Equals(value object?) bool -> switch value {
        case other is VectorPathCommand: Equals(other)
        case _: false
    }

    public override func GetHashCode() int32 {
        let hash = HashCode()
        hash.Add(int32(Kind))
        hash.Add(X1)
        hash.Add(Y1)
        hash.Add(X2)
        hash.Add(Y2)
        hash.Add(X3)
        hash.Add(Y3)
        hash.Add(RadiusX)
        hash.Add(RadiusY)
        hash.Add(RotationDegrees)
        hash.Add(LargeArc)
        hash.Add(SweepClockwise)
        return hash.ToHashCode()
    }
}

internal class VectorPathData {
    private var commandBuffer([]VectorPathCommand)?
    private let immutableHash uint64
    private let immutableHasClosedContour bool
    internal let ViewBoxX float64
    internal let ViewBoxY float64
    internal let StoredWidth float64
    internal let StoredHeight float64
    private let immutableNormalizedQuadratics([]PathQuadratic)?
    private let immutableNormalizedContours([]PathContour)?
    private let normalizedOwner VectorPathNormalizedOwner?
    internal let CurveSource VectorPathData?
    internal var BandEncoding PathBandEncoding?
    internal var CachedGeometry PathGeometry?
    internal var CachedStrokeEntries List[PathStrokeEntry]?
    internal var CachedStrokeSource PathStrokeSource?
    internal var CachedRoundedEntries List[PathRoundedEntry]?
    internal var CachedStrokeHitSource ShapeStrokeHitSource?

    internal prop Hash uint64 {
        get {
            guard let owner = normalizedOwner else {
                return immutableHash
            }
            return owner.ContentHash
        }
    }

    internal prop HasClosedContour bool {
        get {
            guard let owner = normalizedOwner else {
                return immutableHasClosedContour
            }
            return owner.HasClosedContour
        }
    }

    internal prop GeometryRevision uint64 {
        get {
            guard let owner = normalizedOwner else {
                return 1uL
            }
            return owner.GeometryRevision
        }
    }

    internal prop NormalizedOwner VectorPathNormalizedOwner? {
        get -> normalizedOwner
    }

    internal prop NormalizedQuadratics([]PathQuadratic)? {
        get {
            guard let owner = normalizedOwner else {
                return immutableNormalizedQuadratics
            }
            return owner.Quadratics
        }
    }

    internal prop NormalizedContours([]PathContour)? {
        get {
            guard let owner = normalizedOwner else {
                return immutableNormalizedContours
            }
            return owner.Contours
        }
    }

    internal prop NormalizedQuadraticCount int32 {
        get {
            guard let owner = normalizedOwner else {
                guard let values = immutableNormalizedQuadratics else {
                    return 0
                }
                return values.Length
            }
            return owner.QuadraticCount
        }
    }

    internal prop NormalizedContourCount int32 {
        get {
            guard let owner = normalizedOwner else {
                guard let values = immutableNormalizedContours else {
                    return 0
                }
                return values.Length
            }
            return owner.ContourCount
        }
    }

    internal prop Commands[]VectorPathCommand {
        get {
            if normalizedOwner != nil {
                return []VectorPathCommand{}
            }
            guard let existing = commandBuffer else {
                guard let quadratics = NormalizedQuadratics else {
                    return []VectorPathCommand{}
                }
                guard let contours = NormalizedContours else {
                    return []VectorPathCommand{}
                }
                let generated = List[VectorPathCommand]()
                var contourIndex int32 = 0
                while contourIndex < contours.Length {
                    let contour = contours[contourIndex]
                    if contour.End > contour.Start {
                        let first = quadratics[contour.Start]
                        generated.Add(
                            VectorPathCommand{
                                Kind: VectorPathCommandKind.MoveTo,
                                X1: float64(first.X0),
                                Y1: float64(first.Y0),
                            }
                        )
                        var curveIndex = contour.Start
                        while curveIndex < contour.End {
                            let curve = quadratics[curveIndex]
                            if PathCurves.IsLinearQuadratic(
                                float64(curve.X0),
                                float64(curve.Y0),
                                float64(curve.CX),
                                float64(curve.CY),
                                float64(curve.X1),
                                float64(curve.Y1)
                            ) {
                                generated.Add(
                                    VectorPathCommand{
                                        Kind: VectorPathCommandKind.LineTo,
                                        X1: float64(curve.X1),
                                        Y1: float64(curve.Y1),
                                    }
                                )
                            } else {
                                generated.Add(
                                    VectorPathCommand{
                                        Kind: VectorPathCommandKind.QuadraticTo,
                                        X1: float64(curve.CX),
                                        Y1: float64(curve.CY),
                                        X2: float64(curve.X1),
                                        Y2: float64(curve.Y1),
                                    }
                                )
                            }
                            curveIndex++
                        }
                        if contour.Closed {
                            generated.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
                        }
                    }
                    contourIndex++
                }
                commandBuffer = generated.ToArray()
                return commandBuffer!!
            }
            return existing
        }
    }

    internal prop CommandCount int32 {
        get {
            guard let existing = commandBuffer else {
                guard let contours = NormalizedContours else {
                    return 0
                }
                guard let quadratics = NormalizedQuadratics else {
                    return 0
                }
                var count int32 = 0
                var contourIndex int32 = 0
                while contourIndex < contours.Length {
                    let contour = contours[contourIndex]
                    if contour.End > contour.Start {
                        count = count + 1 + (contour.End - contour.Start)
                        if contour.Closed {
                            count++
                        }
                    }
                    contourIndex++
                }
                return count
            }
            return existing.Length
        }
    }

    internal init(
        commands[]VectorPathCommand,
        hash uint64,
        hasClosedContour bool,
        viewBoxX float64,
        viewBoxY float64,
        storedWidth float64,
        storedHeight float64
    ) {
        commandBuffer = commands
        immutableHash = hash
        immutableHasClosedContour = hasClosedContour
        ViewBoxX = viewBoxX
        ViewBoxY = viewBoxY
        StoredWidth = storedWidth
        StoredHeight = storedHeight
        immutableNormalizedQuadratics = nil
        immutableNormalizedContours = nil
        normalizedOwner = nil
    }

    internal init(
        commands[]VectorPathCommand,
        hash uint64,
        hasClosedContour bool,
        viewBoxX float64,
        viewBoxY float64,
        storedWidth float64,
        storedHeight float64,
        normalizedQuadratics[]PathQuadratic,
        normalizedContours[]PathContour,
        curveSource VectorPathData? = nil
    ) {
        commandBuffer = nil
        immutableHash = hash
        immutableHasClosedContour = hasClosedContour
        ViewBoxX = viewBoxX
        ViewBoxY = viewBoxY
        StoredWidth = storedWidth
        StoredHeight = storedHeight
        immutableNormalizedQuadratics = normalizedQuadratics
        immutableNormalizedContours = normalizedContours
        normalizedOwner = nil
        CurveSource = curveSource
    }

    internal init(
        owner VectorPathNormalizedOwner,
        viewBoxX float64,
        viewBoxY float64,
        storedWidth float64,
        storedHeight float64
    ) {
        commandBuffer = nil
        immutableHash = 0uL
        immutableHasClosedContour = false
        ViewBoxX = viewBoxX
        ViewBoxY = viewBoxY
        StoredWidth = storedWidth
        StoredHeight = storedHeight
        immutableNormalizedQuadratics = nil
        immutableNormalizedContours = nil
        normalizedOwner = owner
    }

    public override func Equals(obj object?) bool -> switch obj {
        case other is VectorPathData: equalsData(other)
        case _: false
    }

    public override func GetHashCode() int32 -> int32((Hash ^ (Hash >> 32)) & uint64(2147483647))

    private func equalsData(other VectorPathData) bool {
        if Object.ReferenceEquals(this, other) {
            return true
        }
        if Hash != other.Hash || ViewBoxX != other.ViewBoxX || ViewBoxY != other.ViewBoxY
        || StoredWidth != other.StoredWidth || StoredHeight != other.StoredHeight {
            return false
        }
        if let leftOwner = normalizedOwner, let rightOwner = other.normalizedOwner {
            return leftOwner.ContentEquals(rightOwner)
        }
        guard let leftQuads = NormalizedQuadratics, let leftContours = NormalizedContours else {
            return other.NormalizedQuadratics == nil && equalsCommands(other)
        }
        guard let rightQuads = other.NormalizedQuadratics, let rightContours = other.NormalizedContours else {
            return false
        }
        return sameNormalizedCurves(
            leftQuads,
            NormalizedQuadraticCount,
            leftContours,
            NormalizedContourCount,
            rightQuads,
            other.NormalizedQuadraticCount,
            rightContours,
            other.NormalizedContourCount
        )
    }

    private func sameNormalizedCurves(
        leftQuads[]PathQuadratic,
        leftQuadCount int32,
        leftContours[]PathContour,
        leftContourCount int32,
        rightQuads[]PathQuadratic,
        rightQuadCount int32,
        rightContours[]PathContour,
        rightContourCount int32
    ) bool {
        if leftQuadCount != rightQuadCount || leftContourCount != rightContourCount {
            return false
        }
        for i in 0 ... leftQuadCount {
            if !leftQuads[i].ContentEquals(rightQuads[i]) {
                return false
            }
        }
        for i in 0 ... leftContourCount {
            if !leftContours[i].ContentEquals(rightContours[i]) {
                return false
            }
        }
        return true
    }

    private func equalsCommands(other VectorPathData) bool {
        if CommandCount != other.CommandCount {
            return false
        }
        var i int32 = 0
        let left = Commands
        let right = other.Commands
        while i < left.Length {
            if !left[i].Equals(right[i]) {
                return false
            }
            i++
        }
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
    public override func Equals(value object?) bool -> switch value {
        case other is VectorPath: Equals(other)
        case _: false
    }

    /// Gets the content hash code.
    public override func GetHashCode() int32 -> payload?.GetHashCode() ?? 0

    /// Gets the view-box left coordinate.
    public prop ViewBoxX float64 {
        get {
            guard let d = payload else {
                return 0.0
            }
            return d.ViewBoxX
        }
    }
    /// Gets the view-box top coordinate.
    public prop ViewBoxY float64 {
        get {
            guard let d = payload else {
                return 0.0
            }
            return d.ViewBoxY
        }
    }
    /// Gets the view-box width.
    public prop ViewBoxWidth float64 {
        get {
            guard let d = payload else {
                return 1.0
            }
            return d.StoredWidth == 0.0 ? 1.0 : d.StoredWidth
        }
    }
    /// Gets the view-box height.
    public prop ViewBoxHeight float64 {
        get {
            guard let d = payload else {
                return 1.0
            }
            return d.StoredHeight == 0.0 ? 1.0 : d.StoredHeight
        }
    }

    internal prop CommandCount int32 {
        get {
            guard let d = payload else {
                return 0
            }
            return d.CommandCount
        }
    }

    internal prop Hash uint64 {
        get {
            guard let d = payload else {
                return uint64(0)
            }
            return d.Hash
        }
    }

    internal prop GeometryRevision uint64 {
        get {
            guard let d = payload else {
                return 1uL
            }
            return d.GeometryRevision
        }
    }

    internal prop NormalizedOwner VectorPathNormalizedOwner? {
        get {
            guard let d = payload else {
                return nil
            }
            return d.NormalizedOwner
        }
    }

    internal prop HasClosedContour bool {
        get {
            guard let d = payload else {
                return false
            }
            return d.HasClosedContour
        }
    }

    internal func UpdateNormalized(
        quadratics[]PathQuadratic,
        quadraticCount int32,
        contours[]PathContour,
        contourCount int32
    ) bool {
        guard let d = payload else {
            return false
        }
        guard let owner = d.NormalizedOwner else {
            return false
        }
        return owner.Update(quadratics, quadraticCount, contours, contourCount)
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
            let parsed = SvgPathParser.Parse(data, nil)
            let bounds = parsed.Bounds()
            let width = bounds.MaxX > bounds.MinX ? bounds.MaxX - bounds.MinX : 1.0
            let height = bounds.MaxY > bounds.MinY ? bounds.MaxY - bounds.MinY : 1.0
            return parsed.ToVectorPath(bounds.MinX, bounds.MinY, width, height)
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
        Parse(data, ElementRect{X: 0.0, Y: 0.0, Width: width, Height: height})

        /// Parses SVG path data in the supplied view box.
        /// Parse once outside Build and retain the result.
        /// @param data The SVG path commands.
        /// @param viewBox The finite view box with positive width and height.
        /// @returns The immutable vector path.
        /// @exception SvgParseException when path data is invalid. Invalid input numbers report their UTF-16 scanner position.
        public func Parse(data string, viewBox ElementRect) VectorPath {
            ArgumentNullException.ThrowIfNull(data, paramName: "data")
            let parsed = SvgPathParser.Parse(data, nil)
            try {
                validateNormalizedViewBox(viewBox.X, viewBox.Y, viewBox.Width, viewBox.Height)
                return parsed.ToVectorPath(viewBox.X, viewBox.Y, viewBox.Width, viewBox.Height)
            } catch (error ArgumentOutOfRangeException) {
                throw SvgParseException(error.Message, error)
            }
        }

        /// Parses SVG path data from a character span using its tight geometry bounds as the view box.
        /// @param data The SVG path commands.
        /// @returns The immutable vector path.
        /// @exception SvgParseException when path data is invalid.
        public func Parse(data ReadOnlySpan[char]) VectorPath -> Parse(data.ToString())

        /// Tries to parse SVG path data using its tight geometry bounds as the view box.
        /// @param data The SVG path commands.
        /// @param result The parsed path on success, or Empty on failure.
        /// @returns True when data parsed as a valid path, otherwise false.
        public func TryParse(data string?, out result VectorPath) bool {
            if data == nil {
                result = Empty
                return false
            }
            try {
                result = Parse(data)
                return true
            } catch (SvgParseException) {
                result = Empty
                return false
            }
        }

        /// Tries to parse SVG path data from a character span using its tight geometry bounds as the view box.
        /// @param data The SVG path commands.
        /// @param result The parsed path on success, or Empty on failure.
        /// @returns True when data parsed as a valid path, otherwise false.
        public func TryParse(data ReadOnlySpan[char], out result VectorPath) bool -> TryParse(data.ToString(), out result)

        /// Tries to parse SVG path data in an origin-anchored view box of the specified size.
        /// @param data The SVG path commands.
        /// @param width The positive finite view-box width.
        /// @param height The positive finite view-box height.
        /// @param result The parsed path on success, or Empty on failure.
        /// @returns True when data and view box are valid, otherwise false.
        public func TryParse(data string?, width float64, height float64, out result VectorPath) bool {
            if data == nil {
                result = Empty
                return false
            }
            try {
                result = Parse(data, width, height)
                return true
            } catch (SvgParseException) {
                result = Empty
                return false
            }
        }

        func (IParsable[VectorPath]) Parse(s string, provider IFormatProvider?) VectorPath -> Parse(s)

        func (ISpanParsable[VectorPath]) Parse(s ReadOnlySpan[char], provider IFormatProvider?) VectorPath -> Parse(s)

        func (IParsable[VectorPath]) TryParse(s string?, provider IFormatProvider?, out result VectorPath) bool -> TryParse(s, out result)

        func (ISpanParsable[VectorPath]) TryParse(s ReadOnlySpan[char], provider IFormatProvider?, out result VectorPath) bool -> TryParse(s, out result)

        /// Creates a unit circle path in a [0, 1] x [0, 1] view box.
        public func Circle() VectorPath -> cachedUnitCircle

        /// Creates a rectangle path with optional corner radius.
        public func Rect(width float64 = 1.0, height float64 = 1.0, radius float64 = 0.0) VectorPath {
            validateNormalizedViewBox(0.0, 0.0, width, height)
            if !finite(radius) || radius < 0.0 {
                throw ArgumentOutOfRangeException("radius")
            }
            let cmds = List[VectorPathCommand]()
            appendRectCommands(cmds, 0.0, 0.0, width, height, radius)
            return Create(cmds.ToArray(), 0.0, 0.0, width, height)
        }

        /// Creates a regular polygon path inscribed in a [0, 1] x [0, 1] view box.
        public func Polygon(sides int32, rotationDegrees float64 = -90.0) VectorPath {
            if sides < 3 {
                throw ArgumentOutOfRangeException("sides")
            }
            if !finite(rotationDegrees) {
                throw ArgumentOutOfRangeException("rotationDegrees")
            }
            let cmds = List[VectorPathCommand]()
            appendPolygonCommands(cmds, 0.5, 0.5, 0.5, sides, rotationDegrees)
            return Create(cmds.ToArray(), 0.0, 0.0, 1.0, 1.0)
        }

        /// Creates a star path inscribed in a [0, 1] x [0, 1] view box.
        public func Star(points int32, innerRatio float64 = 0.5, rotationDegrees float64 = -90.0) VectorPath {
            if points < 2 {
                throw ArgumentOutOfRangeException("points")
            }
            if !finite(innerRatio) || innerRatio <= 0.0 || innerRatio >= 1.0 {
                throw ArgumentOutOfRangeException("innerRatio")
            }
            if !finite(rotationDegrees) {
                throw ArgumentOutOfRangeException("rotationDegrees")
            }
            let cmds = List[VectorPathCommand]()
            appendStarCommands(cmds, 0.5, 0.5, 0.5, 0.5 * innerRatio, points, rotationDegrees)
            return Create(cmds.ToArray(), 0.0, 0.0, 1.0, 1.0)
        }

        /// Creates a straight line segment path.
        public func Line(x1 float64, y1 float64, x2 float64, y2 float64) VectorPath {
            if !finite(x1) || !finite(y1) || !finite(x2) || !finite(y2) {
                throw ArgumentOutOfRangeException("x1")
            }
            let minX = Math.Min(x1, x2)
            let minY = Math.Min(y1, y2)
            let w = Math.Max(1.0, Math.Abs(x2 - x1))
            let h = Math.Max(1.0, Math.Abs(y2 - y1))
            return Create(
                []VectorPathCommand{
                    VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: x1, Y1: y1},
                    VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x2, Y1: y2},
                },
                minX,
                minY,
                w,
                h
            )
        }

        private let cachedUnitCircle VectorPath = buildUnitCircle()

        private func buildUnitCircle() VectorPath {
            let cmds = List[VectorPathCommand]()
            appendEllipseCommands(cmds, 0.5, 0.5, 0.5, 0.5)
            return Create(cmds.ToArray(), 0.0, 0.0, 1.0, 1.0)
        }

        internal func appendEllipseCommands(
            cmds List[VectorPathCommand],
            cx float64,
            cy float64,
            rx float64,
            ry float64
        ) {
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: cx - rx, Y1: cy})
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.ArcTo,
                    X1: cx + rx,
                    Y1: cy,
                    RadiusX: rx,
                    RadiusY: ry,
                    RotationDegrees: 0.0,
                    LargeArc: false,
                    SweepClockwise: true,
                }
            )
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.ArcTo,
                    X1: cx - rx,
                    Y1: cy,
                    RadiusX: rx,
                    RadiusY: ry,
                    RotationDegrees: 0.0,
                    LargeArc: false,
                    SweepClockwise: true,
                }
            )
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
        }

        internal func appendEllipseCcwCommands(
            cmds List[VectorPathCommand],
            cx float64,
            cy float64,
            rx float64,
            ry float64
        ) {
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: cx - rx, Y1: cy})
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.ArcTo,
                    X1: cx + rx,
                    Y1: cy,
                    RadiusX: rx,
                    RadiusY: ry,
                    RotationDegrees: 0.0,
                    LargeArc: false,
                    SweepClockwise: false,
                }
            )
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.ArcTo,
                    X1: cx - rx,
                    Y1: cy,
                    RadiusX: rx,
                    RadiusY: ry,
                    RotationDegrees: 0.0,
                    LargeArc: false,
                    SweepClockwise: false,
                }
            )
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
        }

        internal func appendRectCommands(
            cmds List[VectorPathCommand],
            x float64,
            y float64,
            width float64,
            height float64,
            radius float64
        ) {
            let r = Math.Min(Math.Max(0.0, radius), Math.Min(width, height) * 0.5)
            if r <= 0.0 {
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: x, Y1: y})
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x + width, Y1: y})
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x + width, Y1: y + height})
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x, Y1: y + height})
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
                return
            }
            let k = r * 0.5522847498307936
            let x2 = x + width
            let y2 = y + height
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: x + r, Y1: y})
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x2 - r, Y1: y})
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.CubicTo,
                    X1: x2 - r + k,
                    Y1: y,
                    X2: x2,
                    Y2: y + r - k,
                    X3: x2,
                    Y3: y + r
                }
            )
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x2, Y1: y2 - r})
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.CubicTo,
                    X1: x2,
                    Y1: y2 - r + k,
                    X2: x2 - r + k,
                    Y2: y2,
                    X3: x2 - r,
                    Y3: y2
                }
            )
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x + r, Y1: y2})
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.CubicTo,
                    X1: x + r - k,
                    Y1: y2,
                    X2: x,
                    Y2: y2 - r + k,
                    X3: x,
                    Y3: y2 - r
                }
            )
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: x, Y1: y + r})
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.CubicTo,
                    X1: x,
                    Y1: y + r - k,
                    X2: x + r - k,
                    Y2: y,
                    X3: x + r,
                    Y3: y
                }
            )
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
        }

        internal func appendArcCommands(
            cmds List[VectorPathCommand],
            cx float64,
            cy float64,
            radius float64,
            startAngle float64,
            sweepAngle float64,
            asPie bool
        ) {
            if radius <= 0.0 || Math.Abs(sweepAngle) < 0.000001 {
                return
            }
            if Math.Abs(sweepAngle) >= 360.0 {
                appendEllipseCommands(cmds, cx, cy, radius, radius)
                return
            }
            let startRad = startAngle * Math.PI / 180.0
            let endRad = (startAngle + sweepAngle) * Math.PI / 180.0
            let sx = cx + radius * Math.Cos(startRad)
            let sy = cy + radius * Math.Sin(startRad)
            let ex = cx + radius * Math.Cos(endRad)
            let ey = cy + radius * Math.Sin(endRad)
            if asPie {
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: cx, Y1: cy})
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.LineTo, X1: sx, Y1: sy})
            } else {
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.MoveTo, X1: sx, Y1: sy})
            }
            cmds.Add(
                VectorPathCommand{
                    Kind: VectorPathCommandKind.ArcTo,
                    X1: ex,
                    Y1: ey,
                    RadiusX: radius,
                    RadiusY: radius,
                    RotationDegrees: 0.0,
                    LargeArc: Math.Abs(sweepAngle) > 180.0,
                    SweepClockwise: sweepAngle > 0.0,
                }
            )
            if asPie {
                cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
            }
        }

        internal func appendPolygonCommands(
            cmds List[VectorPathCommand],
            cx float64,
            cy float64,
            radius float64,
            sides int32,
            rotationDegrees float64
        ) {
            let step = (Math.PI * 2.0) / float64(sides)
            let baseRad = rotationDegrees * Math.PI / 180.0
            for i in 0 ... sides {
                let a = baseRad + step * float64(i)
                let px = cx + radius * Math.Cos(a)
                let py = cy + radius * Math.Sin(a)
                cmds.Add(
                    VectorPathCommand{
                        Kind: i == 0 ? VectorPathCommandKind.MoveTo : VectorPathCommandKind.LineTo,
                        X1: px,
                        Y1: py,
                    }
                )
            }
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
        }

        internal func appendStarCommands(
            cmds List[VectorPathCommand],
            cx float64,
            cy float64,
            outerRadius float64,
            innerRadius float64,
            points int32,
            rotationDegrees float64
        ) {
            let total = points * 2
            let step = Math.PI / float64(points)
            let baseRad = rotationDegrees * Math.PI / 180.0
            for i in 0 ... total {
                let r = (i & 1) == 0 ? outerRadius : innerRadius
                let a = baseRad + step * float64(i)
                let px = cx + r * Math.Cos(a)
                let py = cy + r * Math.Sin(a)
                cmds.Add(
                    VectorPathCommand{
                        Kind: i == 0 ? VectorPathCommandKind.MoveTo : VectorPathCommandKind.LineTo,
                        X1: px,
                        Y1: py,
                    }
                )
            }
            cmds.Add(VectorPathCommand{Kind: VectorPathCommandKind.Close})
        }

        internal func Create(
            commands[]VectorPathCommand,
            viewBoxX float64,
            viewBoxY float64,
            viewBoxWidth float64,
            viewBoxHeight float64
        ) VectorPath {
            let storedWidth = viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth
            let storedHeight = viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight
            // Empty unit-view-box content collapses to the default Empty value.
            if commands.Length == 0 && viewBoxX == 0.0 && viewBoxY == 0.0
            && storedWidth == 0.0 && storedHeight == 0.0 {
                return VectorPath{}
            }
            var closed = false
            for i in 0 ... commands.Length {
                if commands[i].Kind == VectorPathCommandKind.Close {
                    closed = true
                }
            }
            let hash = contentHash(commands, viewBoxX, viewBoxY, storedWidth, storedHeight)
            return VectorPath{
                payload: VectorPathData(commands, hash, closed, viewBoxX, viewBoxY, storedWidth, storedHeight),
            }
        }

        internal func CreateNormalized(
            quadratics[]PathQuadratic,
            contours[]PathContour,
            viewBoxX float64,
            viewBoxY float64,
            viewBoxWidth float64,
            viewBoxHeight float64,
            curveSource VectorPathData? = nil
        ) VectorPath {
            validateNormalized(quadratics, contours, viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
            let storedWidth = viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth
            let storedHeight = viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight
            if quadratics.Length == 0 && contours.Length == 0 && viewBoxX == 0.0 && viewBoxY == 0.0
            && storedWidth == 0.0 && storedHeight == 0.0 {
                return VectorPath{}
            }
            let hash = normalizedHash(quadratics, contours, viewBoxX, viewBoxY, storedWidth, storedHeight)
            var closed = false
            var contourIndex int32 = 0
            while contourIndex < contours.Length {
                if contours[contourIndex].Closed {
                    closed = true
                }
                contourIndex++
            }
            return VectorPath{
                payload: VectorPathData(
                    []VectorPathCommand{},
                    hash,
                    closed,
                    viewBoxX,
                    viewBoxY,
                    storedWidth,
                    storedHeight,
                    quadratics,
                    contours,
                    curveSource
                ),
            }
        }

        internal func CreateNormalizedTrusted(
            quadratics[]PathQuadratic,
            contours[]PathContour,
            viewBoxX float64,
            viewBoxY float64,
            viewBoxWidth float64,
            viewBoxHeight float64,
            curveSource VectorPathData?,
            closed bool
        ) VectorPath {
            let storedWidth = viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth
            let storedHeight = viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight
            if quadratics.Length == 0 && contours.Length == 0 && viewBoxX == 0.0 && viewBoxY == 0.0
            && storedWidth == 0.0 && storedHeight == 0.0 {
                return VectorPath{}
            }
            let hash = normalizedHash(quadratics, contours, viewBoxX, viewBoxY, storedWidth, storedHeight)
            return VectorPath{
                payload: VectorPathData(
                    []VectorPathCommand{},
                    hash,
                    closed,
                    viewBoxX,
                    viewBoxY,
                    storedWidth,
                    storedHeight,
                    quadratics,
                    contours,
                    curveSource
                ),
            }
        }

        internal func CreateMutableNormalized(
            owner VectorPathNormalizedOwner,
            viewBoxX float64,
            viewBoxY float64,
            viewBoxWidth float64,
            viewBoxHeight float64
        ) VectorPath {
            if owner == nil {
                throw ArgumentNullException("owner")
            }
            validateNormalizedViewBox(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
            let storedWidth = viewBoxWidth == 1.0 ? 0.0 : viewBoxWidth
            let storedHeight = viewBoxHeight == 1.0 ? 0.0 : viewBoxHeight
            return VectorPath{payload: VectorPathData(owner, viewBoxX, viewBoxY, storedWidth, storedHeight),}
        }

        private func validateNormalized(
            quadratics[]PathQuadratic,
            contours[]PathContour,
            viewBoxX float64,
            viewBoxY float64,
            viewBoxWidth float64,
            viewBoxHeight float64
        ) {
            validateNormalizedViewBox(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
            var curveIndex int32 = 0
            while curveIndex < quadratics.Length {
                let curve = quadratics[curveIndex]
                if !finite(curve.X0) || !finite(curve.Y0) || !finite(curve.CX)
                || !finite(curve.CY) || !finite(curve.X1) || !finite(curve.Y1) {
                    throw ArgumentOutOfRangeException("quadratics")
                }
                curveIndex++
            }
            var contourIndex int32 = 0
            while contourIndex < contours.Length {
                let contour = contours[contourIndex]
                if contour.Start < 0 || contour.End < contour.Start || contour.End > quadratics.Length
                || (contour.Closed && contour.End == contour.Start) {
                    throw ArgumentOutOfRangeException("contours")
                }
                if contour.End > contour.Start {
                    let first = quadratics[contour.Start]
                    var currentIndex = contour.Start + 1
                    while currentIndex < contour.End {
                        let previous = quadratics[currentIndex - 1]
                        let current = quadratics[currentIndex]
                        if current.X0 != previous.X1 || current.Y0 != previous.Y1 {
                            throw ArgumentException("quadratic contour is not connected", "contours")
                        }
                        currentIndex++
                    }
                    if contour.Closed {
                        let last = quadratics[contour.End - 1]
                        if last.X1 != first.X0 || last.Y1 != first.Y0 {
                            throw ArgumentException("closed quadratic contour is not closed", "contours")
                        }
                    }
                }
                contourIndex++
            }
        }

        private func validateNormalizedViewBox(
            viewBoxX float64,
            viewBoxY float64,
            viewBoxWidth float64,
            viewBoxHeight float64
        ) {
            if !finite(viewBoxX) || !finite(viewBoxY) || !finite(viewBoxWidth)
            || !finite(viewBoxHeight) || viewBoxWidth <= 0.0 || viewBoxHeight <= 0.0 {
                throw ArgumentOutOfRangeException("viewBox")
            }
        }

        private func finite(value float64) bool -> !Double.IsNaN(value) && !Double.IsInfinity(value)

        private func finite(value float32) bool -> !Single.IsNaN(value) && !Single.IsInfinity(value)

        private func contentHash(
            commands[]VectorPathCommand,
            viewBoxX float64,
            viewBoxY float64,
            storedWidth float64,
            storedHeight float64
        ) uint64 {
            var h = uint64(1469598103934665603)
            h = hashDouble(h, viewBoxX)
            h = hashDouble(h, viewBoxY)
            h = hashDouble(h, storedWidth)
            h = hashDouble(h, storedHeight)
            for i in 0 ... commands.Length {
                let c = commands[i]
                h = mix(h, uint64(int32(c.Kind)))
                h = hashDouble(h, c.X1)
                h = hashDouble(h, c.Y1)
                h = hashDouble(h, c.X2)
                h = hashDouble(h, c.Y2)
                h = hashDouble(h, c.X3)
                h = hashDouble(h, c.Y3)
                h = hashDouble(h, c.RadiusX)
                h = hashDouble(h, c.RadiusY)
                h = hashDouble(h, c.RotationDegrees)
                h = mix(h, c.LargeArc ? uint64(1) : uint64(0))
                h = mix(h, c.SweepClockwise ? uint64(1) : uint64(0))
            }
            return h
        }

        private func normalizedHash(
            quadratics[]PathQuadratic,
            contours[]PathContour,
            viewBoxX float64,
            viewBoxY float64,
            storedWidth float64,
            storedHeight float64
        ) uint64 {
            var h = uint64(1469598103934665603)
            h = hashDouble(h, viewBoxX)
            h = hashDouble(h, viewBoxY)
            h = hashDouble(h, storedWidth)
            h = hashDouble(h, storedHeight)
            var contourIndex int32 = 0
            while contourIndex < contours.Length {
                let contour = contours[contourIndex]
                if contour.End > contour.Start {
                    let first = quadratics[contour.Start]
                    h = hashCommand(
                        h,
                        VectorPathCommandKind.MoveTo,
                        float64(first.X0),
                        float64(first.Y0),
                        0.0,
                        0.0,
                        0.0,
                        0.0,
                        0.0,
                        0.0,
                        0.0,
                        false,
                        false
                    )
                    var curveIndex = contour.Start
                    while curveIndex < contour.End {
                        let curve = quadratics[curveIndex]
                        h = hashCommand(
                            h,
                            VectorPathCommandKind.QuadraticTo,
                            float64(curve.CX),
                            float64(curve.CY),
                            float64(curve.X1),
                            float64(curve.Y1),
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            false,
                            false
                        )
                        curveIndex++
                    }
                    if contour.Closed {
                        h = hashCommand(
                            h,
                            VectorPathCommandKind.Close,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            0.0,
                            false,
                            false
                        )
                    }
                }
                contourIndex++
            }
            return h
        }

        private func hashCommand(
            h uint64,
            kind VectorPathCommandKind,
            x1 float64,
            y1 float64,
            x2 float64,
            y2 float64,
            x3 float64,
            y3 float64,
            radiusX float64,
            radiusY float64,
            rotation float64,
            largeArc bool,
            sweep bool
        ) uint64 {
            var result = mix(h, uint64(int32(kind)))
            result = hashDouble(result, x1)
            result = hashDouble(result, y1)
            result = hashDouble(result, x2)
            result = hashDouble(result, y2)
            result = hashDouble(result, x3)
            result = hashDouble(result, y3)
            result = hashDouble(result, radiusX)
            result = hashDouble(result, radiusY)
            result = hashDouble(result, rotation)
            result = mix(result, largeArc ? uint64(1) : uint64(0))
            return mix(result, sweep ? uint64(1) : uint64(0))
        }

        private func hashDouble(h uint64, value float64) uint64 {
            let normalized = value == 0.0 ? 0.0 : value
            return mix(h, uint64(BitConverter.DoubleToInt64Bits(normalized)))
        }

        private func mix(h uint64, value uint64) uint64 -> (h ^ value) * uint64(1099511628211)

        /// Gets an empty path with a unit view box.
        public prop Empty VectorPath {
            get -> VectorPath{}
        }
    }
}

/// Tests whether two vector paths have equal content.
public func (left VectorPath) operator == (right VectorPath) bool -> left.Equals(right)

/// Tests whether two vector paths have different content.
public func (left VectorPath) operator != (right VectorPath) bool -> !left.Equals(right)
