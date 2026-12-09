package Goo

import System
import Xunit

public class PathBuilderFixtures {
    @Fact
    public func PrimitivesAppendClosedContoursInViewBoxCoordinates() -> UiTestThread.Check(
        check_PrimitivesAppendClosedContoursInViewBoxCoordinates
    )

    private func check_PrimitivesAppendClosedContoursInViewBoxCoordinates() bool {
        let painter = Painter()
        painter.EnsureRecorded(
            (p, _) -> {
                p.Fill = Color.White
                p.Rect(10.0, 20.0, 30.0, 40.0)
                p.Ellipse(Point(25.0, 40.0), 15.0, 20.0)
                p.Rect(10.0, 20.0, 30.0, 40.0, 50.0)
            },
            100.0F,
            100.0F,
            1uL
        )
        if painter.Commands.Count != 3 {
            return false
        }
        for i in 0 ... 3 {
            let geom = PathGeometry.For(painter.Commands[i].Path)
            if geom.ContourCount != 1 || !geom.Contours[0].Closed {
                return false
            }
        }
        if !VectorPath.Rect(1.0, 1.0, 0.0).Equals(VectorPath.Rect(1.0, 1.0)) {
            return false
        }
        try {
            let _ = VectorPath.Rect(1.0, 1.0, -1.0)
        } catch (_ ArgumentOutOfRangeException) {
            return true
        }
        return false
    }

    @Fact
    public func ResetPreservesPublishedPathAndClearsContour() -> UiTestThread.Check(
        check_ResetPreservesPublishedPathAndClearsContour
    )

    private func check_ResetPreservesPublishedPathAndClearsContour() bool {
        let painter = Painter()
        painter.EnsureRecorded(
            (p, _) -> {
                p.Stroke = Stroke(Color.White, 1.0)
                p.MoveTo(2.0, 3.0)
                p.LineTo(12.0, 3.0)
            },
            10.0F,
            20.0F,
            1uL
        )
        if painter.Commands.Count != 1 {
            return false
        }
        let first = painter.Commands[0].Path
        let firstHash = first.Hash
        let firstGeometry = PathGeometry.For(first)
        if firstGeometry.QuadraticCount != 1
        || firstGeometry.Quadratics[0].X1 != 12.0F
        || firstGeometry.Quadratics[0].Y1 != 3.0F {
            return false
        }

        painter.EnsureRecorded(
            (p, _) -> {
                p.Stroke = Stroke(Color.White, 1.0)
                p.MoveTo(2.0, 3.0)
                p.LineTo(2.0, 13.0)
            },
            10.0F,
            20.0F,
            2uL
        )
        if painter.Commands.Count != 1 {
            return false
        }
        let second = painter.Commands[0].Path
        let secondGeometry = PathGeometry.For(second)
        let parsed = VectorPath.Parse("M 2 3 L 2 13", ElementRect{X: 2.0, Y: 3.0, Width: 10.0, Height: 20.0})
        return first.Hash == firstHash
        && PathGeometry.For(first).QuadraticCount == 1
        && PathGeometry.For(first).Quadratics[0].X1 == 12.0F
        && PathGeometry.For(first).Quadratics[0].Y1 == 3.0F
        && secondGeometry.QuadraticCount == 1
        && secondGeometry.Quadratics[0].X1 == 2.0F
        && secondGeometry.Quadratics[0].Y1 == 13.0F
        && parsed.ViewBoxX == 2.0 && parsed.ViewBoxY == 3.0
        && parsed.ViewBoxWidth == 10.0 && parsed.ViewBoxHeight == 20.0
    }
}
