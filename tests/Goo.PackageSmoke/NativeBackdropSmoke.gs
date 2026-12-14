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
    for opening in 0 ... 3 {
        let root = TitlebarProbeCell{}
        let window = Window{
            Title: "Goo native backdrop smoke " + opening.ToString(),
            Size: LayoutSize(320, 200),
            VSync: false,
            Backdrop: WindowBackdrop.Blurred,
            ThemeMode: ThemeMode.Dark,
            ContentUnderTitlebar: true,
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
            window.ThemeMode = ThemeMode.Light
            Application.Post(() -> {
                NativeBackdropProbe.Verify(window)
                BackdropRequire(window.BackdropAvailable == available, "Live theme mode changed backdrop support")
                window.ThemeMode = ThemeMode.System
                Application.Post(() -> {
                    NativeBackdropProbe.Verify(window)
                    window.Backdrop = WindowBackdrop.Transparent
                    Application.Post(() -> {
                        BackdropRequire(!window.BackdropAvailable, "Disabled backdrop retained native blur")
                        stage = 4
                        requestCapture(false)
                    })
                })
            })
        }

        let checkFullscreen = () -> {
            let actual = window.CapturePlacement()?.State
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
                NativeBackdropProbe.Verify(window)
                if OperatingSystem.IsMacOS() {
                    BackdropRequire(root.Controls != nil, "Build did not see native titlebar controls")
                    stage = 2
                    window.State = WindowState.Fullscreen
                } else {
                    BackdropRequire(window.TitlebarControlsRect == nil, "Other platforms exposed native titlebar controls")
                    continueAfterFullscreen()
                }
            } else if stage == 4 {
                window.Backdrop = WindowBackdrop.Blurred
                window.Size = LayoutSize(360 + opening * 8, 220 + opening * 8)
                Application.Post(() -> {
                    BackdropRequire(window.BackdropAvailable == available, "Backdrop support changed after resize")
                    window.ContentUnderTitlebar = false
                    BackdropRequire(window.TitlebarControlsRect == nil, "Disabled full-size content retained titlebar controls")
                    window.ContentUnderTitlebar = true
                    NativeBackdropProbe.Verify(window)
                    BackdropRequire(window.Hide(), "Backdrop window did not hide")
                    Application.Post(() -> {
                        BackdropRequire(window.Show(), "Backdrop window did not show")
                        GC.Collect()
                        GC.WaitForPendingFinalizers()
                        GC.Collect()
                        stage = 5
                    })
                })
            } else if stage == 6 {
                Application.Post(() -> {
                    completed = true
                    Console.WriteLine("Native backdrop opening=" + opening.ToString() + " available=" + available.ToString())
                    window.RequestClose()
                })
            }
        }

        startCapture = () -> {
            capturePending = false
            let pending = window.CaptureAsync()
            pending.ContinueWith(_ -> {
                let capture = pending.GetAwaiter().GetResult()
                Application.Post(() -> {
                    if capture == nil {
                        capturePending = true
                        return
                    }
                    handleCapture(capture)
                })
            })
        }

        root.OnBuild = () -> { let _ = Application.Post(checkFullscreen) }
        window.StateChanged += _ -> checkFullscreen()
        window.Open()
        window.Every(TimeSpan.FromMilliseconds(16.0), () -> {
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

        window.After(TimeSpan.FromMilliseconds(30000.0), () -> { throw InvalidOperationException("Backdrop smoke timed out at stage " + stage.ToString()) })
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
        opaque.Backdrop = WindowBackdrop.Blurred
        BackdropRequire(
            opaque.Backdrop == WindowBackdrop.Blurred && !opaque.BackdropAvailable,
            "Opaque window post-Open backdrop toggle failed"
        )
        opaque.Backdrop = WindowBackdrop.Opaque
    } finally {
        BackdropClose(opaque)
    }
    Console.WriteLine("Native backdrop options, lifecycle and fallback smoke passed")
}
