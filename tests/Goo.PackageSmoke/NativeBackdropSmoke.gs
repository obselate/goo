package GooPackageSmoke

import Goo
import System
import System.Threading.Tasks

class TitlebarProbeCell : Cell {
    internal var Host Window?
    internal var Controls ElementRect?
    internal var OnBuild Action?

    protected override func Build() Blob {
        Controls = Host?.TitlebarControlsRect
        OnBuild?.Invoke()
        return Container{}
    }
}

func BackdropRequire(value bool, message string) {
    if !value {
        throw InvalidOperationException(message)
    }
}

func BackdropClose(window Window) {
    if window.IsOpen {
        window.RequestClose()
        Application.Run(window)
    }
    BackdropRequire(!window.IsOpen, "Backdrop window did not close")
    BackdropRequire(!window.BackdropAvailable, "Closed window retained a native backdrop")
}

func RunNativeBackdropSmoke(requireBackdrop bool? = nil) {
    let maskAlpha = []uint8{0, 255, 128, 255}
    let mask = WindowBackdropMask(2, 2, maskAlpha)
    Array.Clear(maskAlpha)
    for opening in 0 ... 3 {
        let root = TitlebarProbeCell{}
        let window = Window{
            Title: "Goo native backdrop smoke " + opening.ToString(),
            Size: LayoutSize(320, 200),
            VSync: false,
            Backdrop: WindowBackdrop.Blur,
            FrameTheme: SystemTheme.Dark,
            ContentUnderTitlebar: true,
            WindowsBackdrop: WindowsBackdropOptions{Material: WindowsBackdropMaterial.Mica},
            MacOSBackdrop: MacOSBackdropOptions{
                Material: MacOSBackdropMaterial.Sidebar,
                State: MacOSBackdropState.Active,
                Emphasized: true,
                Mask: mask,
            },
            WaylandBackdrop: WaylandBackdropOptions{CornerRadius: 12, Region: ElementRect{X: 8.5, Y: 12.5, Width: 143, Height: 95}},
            BackdropFallbackColor: Color.Rgb(18, 52, 86),
            Background: Color.Rgb(9, 11, 16).WithOpacity(0.35),
            Root: root,
        }
        root.Host = window
        BackdropRequire(!window.BackdropAvailable, "Unopened window advertised native blur")
        var available = false
        var stage = 0
        var capturePending = false
        var captureOpaque = false
        var completed = false

        var startCapture Action? = nil

        let requestCapture = (opaque bool) -> {
            captureOpaque = opaque
            startCapture?()
        }

        let continueAfterFullscreen = () -> {
            window.FrameTheme = SystemTheme.Light
            window.WindowsBackdrop = WindowsBackdropOptions{Material: WindowsBackdropMaterial.MicaAlt}
            window.MacOSBackdrop = MacOSBackdropOptions{
                Material: MacOSBackdropMaterial.HudWindow,
                State: MacOSBackdropState.Inactive,
            }
            window.WaylandBackdrop = WaylandBackdropOptions{Region: ElementRect{X: 20, Y: 24, Width: 80, Height: 64}}
            window.Post(() -> {
                NativeBackdropProbe.Verify(window, 4, 13, 2, false, false)
                BackdropRequire(window.BackdropAvailable == available, "Live native options changed support")
                window.WindowsBackdrop = WindowsBackdropOptions{Material: WindowsBackdropMaterial.Automatic}
                window.FrameTheme = SystemTheme.Unknown
                window.WaylandBackdrop = WaylandBackdropOptions{Region: ElementRect{X: 0.5, Width: 0, Height: 50}}
                window.Post(() -> {
                    NativeBackdropProbe.Verify(window, 0, 13, 2, false, false)
                    window.Backdrop = WindowBackdrop.None
                    window.Post(() -> {
                        BackdropRequire(!window.BackdropAvailable, "Disabled backdrop retained native blur")
                        stage = 4
                        requestCapture(false)
                    })
                })
            })
        }

        let checkFullscreen = () -> {
            let actual = window.CapturePlacement().Placement?.State
            if stage == 2 && window.State == WindowState.Fullscreen && actual == WindowState.Fullscreen && root.Controls == nil {
                stage = 3
                window.State = WindowState.Normal
            } else if stage == 3 && window.State == WindowState.Normal && actual == WindowState.Normal && root.Controls != nil {
                stage = 4
                continueAfterFullscreen()
            }
        }

        let handleCapture = (capture WindowCapture) -> {
            let alpha = int32(capture.Pixels[3])
            BackdropRequire(
                captureOpaque ? alpha == 255 : Math.Abs(alpha - 89) <= 1,
                "Backdrop fallback did not preserve the expected framebuffer alpha: " + alpha.ToString()
            )
            if stage == 1 {
                NativeBackdropProbe.Verify(window, 2, 7, 1, true, true)
                if OperatingSystem.IsMacOS() {
                    BackdropRequire(root.Controls != nil, "Build did not see native titlebar controls")
                    stage = 2
                    window.State = WindowState.Fullscreen
                } else {
                    BackdropRequire(window.TitlebarControlsRect == nil, "Other platforms exposed native titlebar controls")
                    continueAfterFullscreen()
                }
            } else if stage == 4 {
                window.WindowsBackdrop = WindowsBackdropOptions{}
                window.MacOSBackdrop = MacOSBackdropOptions{}
                window.WaylandBackdrop = WaylandBackdropOptions{CornerRadius: 12}
                window.Backdrop = WindowBackdrop.Blur
                window.Size = LayoutSize(360 + opening * 8, 220 + opening * 8)
                window.Post(() -> {
                    BackdropRequire(window.BackdropAvailable == available, "Backdrop support changed after resize")
                    window.ContentUnderTitlebar = false
                    BackdropRequire(window.TitlebarControlsRect == nil, "Disabled full-size content retained titlebar controls")
                    window.ContentUnderTitlebar = true
                    NativeBackdropProbe.Verify(window, 3, 21, 0, false, false)
                    BackdropRequire(window.Hide() == WindowOperationResult.Accepted, "Backdrop window did not hide")
                    window.Post(() -> {
                        BackdropRequire(window.Show() == WindowOperationResult.Accepted, "Backdrop window did not show")
                        GC.Collect()
                        GC.WaitForPendingFinalizers()
                        GC.Collect()
                        stage = 5
                    })
                })
            } else if stage == 6 {
                var invalidRegionRejected bool
                try {
                    window.WaylandBackdrop = WaylandBackdropOptions{Region: ElementRect{Width: Double.NaN}}
                } catch (error ArgumentOutOfRangeException) {
                    invalidRegionRejected = true
                }
                BackdropRequire(invalidRegionRejected && window.WaylandBackdrop.Region == nil,
                    "Invalid region changed the active backdrop")
                for radius in []float64{-1.0, Double.NaN, Double.PositiveInfinity} {
                    var rejected bool
                    try {
                        window.WaylandBackdrop = WaylandBackdropOptions{CornerRadius: radius}
                    } catch (error ArgumentOutOfRangeException) {
                        rejected = true
                    }
                    BackdropRequire(rejected && window.WaylandBackdrop.CornerRadius == 12,
                        "Invalid radius changed the active backdrop")
                }
                window.WaylandBackdrop = WaylandBackdropOptions{}
                window.Post(() -> {
                    completed = true
                    Console.WriteLine("Native backdrop opening=" + opening.ToString() + " available=" + available.ToString())
                    window.RequestClose()
                })
            }
        }

        startCapture = () -> {
            capturePending = false
            window.CaptureAsync().ContinueWith((task Task[OffscreenRenderResult]) -> {
                let result = task.GetAwaiter().GetResult()
                window.Post(() -> {
                    if result.Status == OffscreenRenderStatus.Busy || result.Status == OffscreenRenderStatus.NotReady {
                        capturePending = true
                        return
                    }
                    if result.Status != OffscreenRenderStatus.Success || result.Capture == nil {
                        throw InvalidOperationException("Backdrop capture failed: " + result.Status.ToString())
                    }
                    handleCapture(result.Capture!!)
                })
            })
        }

        root.OnBuild = () -> window.Post(checkFullscreen)
        window.StateChanged += _ -> checkFullscreen()
        window.Open()
        window.Every(16.0, () -> {
            if !window.IsVisible { return }
            if capturePending {
                startCapture?()
                return
            }
            if stage == 0 {
                available = window.BackdropAvailable
                if requireBackdrop == true {
                    BackdropRequire(available, "Expected compositor blur is unavailable")
                }
                if requireBackdrop == false {
                    BackdropRequire(!available, "Expected a compositor without blur")
                }
                stage = 1
                requestCapture(!available)
            } else if stage == 2 || stage == 3 {
                checkFullscreen()
            } else if stage == 5 {
                BackdropRequire(window.BackdropAvailable == available, "Backdrop support changed after show")
                stage = 6
                requestCapture(!available)
            }
        })

        window.After(30000.0, () -> { throw InvalidOperationException("Backdrop smoke timed out at stage " + stage.ToString()) })
        try {
            Application.Run(window)
            BackdropRequire(completed, "Backdrop smoke closed before completing")
        } finally {
            BackdropClose(window)
        }
    }
    let opaque = Window{Title: "Goo opaque backdrop smoke", Size: LayoutSize(160, 100), VSync: false, Root: EmptySmokeCell{}}
    opaque.Open()
    try {
        var rejected bool
        try {
            opaque.Backdrop = WindowBackdrop.Blur
        } catch (error InvalidOperationException) {
            rejected = true
        }
        BackdropRequire(
            rejected && opaque.Backdrop == WindowBackdrop.None,
            "Opaque window accepted live blur without an alpha surface"
        )
    } finally {
        BackdropClose(opaque)
    }
    Console.WriteLine("Native backdrop options, lifecycle and fallback smoke passed")
}
