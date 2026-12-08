package GooAsyncReadbackSmoke

import Goo
import System
import System.IO

class ScrollbarSmokeCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: Length.Percent(100),
        .Height: Length.Percent(100),
        .Focusable: true,
        .BackgroundColor: Color.Rgb(12, 20, 32),
        .OverflowY: Overflow.Scroll,
        .ScrollbarY: Scrollbar{
            Visibility: ScrollbarVisibility.Always,
            Thickness: 12,
            HitThickness: 18,
            Inset: 8,
            MinThumbLength: 32,
            ReserveSpace: true,
            Radius: 6,
            TrackColor: Color.Rgb(176, 42, 74),
            ThumbColor: Color.Rgb(38, 224, 112),
        },
        Container{Width: Length.Percent(100), Height: 420, FlexShrink: 0, BackgroundColor: Color.Rgb(28, 84, 180),},
    }
}

func RunScrollbarSmoke() {
    let cell = ScrollbarSmokeCell{}
    let capturedError = StringWriter()
    let originalError = Console.Error
    var window Window? = nil
    try {
        let opened = Window{
            Title: "Goo scrollbar visual interaction gate",
            Size: LayoutSize(180, 140),
            VSync: false,
            Decorated: false,
            Resizable: true,
            Root: cell,
        }
        window = opened
        Console.SetError(capturedError)
        opened.Open()
        WindowReadbackTestFixture.ForceRender(opened, 0.0)
        WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
        let metrics = WindowReadbackTestFixture.Metrics(opened)
        let rootNode = opened.Tree!!
        var initialGeom ScrollThumbGeometry
        Require(
            WindowReadbackTestFixture.VerticalScrollThumb(rootNode, out initialGeom),
            "Scrollbar geometry was not computed"
        )
        let track = initialGeom.TrackBounds
        let initialThumb = initialGeom.Bounds
        Require(
            track.W == 12.0F && track.H > initialThumb.H
            && initialThumb.W == 12.0F && initialThumb.H >= 32.0F,
            "Scrollbar visual geometry is incorrect"
        )

        let first = PrimitiveReadback(opened, metrics)
        let initialCenterX = float64(initialThumb.X + initialThumb.W * 0.5F)
        let initialCenterY = float64(initialThumb.Y + initialThumb.H * 0.5F)
        let initialPixel = PrimitiveLogicalPixel(first.Pixels, first.Width, metrics, initialCenterX, initialCenterY)
        Require(
            int32(initialPixel[1]) > int32(initialPixel[0]) + 100
            && int32(initialPixel[1]) > int32(initialPixel[2]) + 70,
            "Scrollbar thumb visual was not rendered: " + PrimitivePixelText(initialPixel)
        )
        PrimitiveRequirePixelNear(
            first.Pixels,
            first.Width,
            metrics,
            float64(track.X + track.W) + 4.0,
            float64(track.Y + track.H * 0.5F),
            uint8(12),
            uint8(20),
            uint8(32),
            8,
            "reserved_gutter"
        )

        let dragY = float64(track.Y + track.H - initialThumb.H * 0.5F)
        WindowReadbackTestFixture.InputQueuePointerMove(opened, initialCenterX, initialCenterY)
        WindowReadbackTestFixture.InputQueuePointerPress(opened, initialCenterX, initialCenterY)
        WindowReadbackTestFixture.InputQueuePointerMove(opened, initialCenterX, dragY)
        WindowReadbackTestFixture.InputQueuePointerRelease(opened, initialCenterX, dragY)
        WindowReadbackTestFixture.ForceRender(opened, 0.0)
        var movedGeom ScrollThumbGeometry
        Require(WindowReadbackTestFixture.VerticalScrollThumb(rootNode, out movedGeom), "Moved scrollbar geometry was not computed")
        let movedThumb = movedGeom.Bounds
        Require(
            rootNode.ScrollY > 0.0F && movedThumb.Y > initialThumb.Y + 30.0F,
            "Scrollbar thumb drag did not move the retained visual"
        )

        let second = PrimitiveReadback(opened, metrics)
        let movedPixel = PrimitiveLogicalPixel(
            second.Pixels,
            second.Width,
            metrics,
            float64(movedThumb.X + movedThumb.W * 0.5F),
            float64(movedThumb.Y + movedThumb.H * 0.5F)
        )
        Require(
            int32(movedPixel[1]) > int32(movedPixel[0]) + 100
            && int32(movedPixel[1]) > int32(movedPixel[2]) + 70,
            "Dragged scrollbar thumb visual was not rendered: " + PrimitivePixelText(movedPixel)
        )

        opened.RequestClose()
        WindowReadbackTestFixture.Pump(opened, 0.0)
        Require(!opened.IsOpen, "Scrollbar smoke window did not close")
    } finally {
        Console.SetError(originalError)
        if let active = window {
            if active.IsOpen {
                active.RequestClose()
                WindowReadbackTestFixture.DrainWindowQueue(active, 10000)
                WindowReadbackTestFixture.Pump(active, 0.0)
            }
        }
    }
    ReadbackValidateCommonDiagnostics(capturedError.ToString())
    Console.WriteLine("scrollbar-visual-interaction: mounted=1 pixels=validated drag=1 callbacks=1 close=1")
}
