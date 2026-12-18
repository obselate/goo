package GooGallery

import Goo
import System
import System.Collections.Generic
import System.Numerics

internal data struct World3D(Effect Shader?, Fov float64, Contrast float64, Fog float64, Playing bool) { }

class World3DCell : Cell[World3D] {
    private let Canvas ElementHandle = ElementHandle{}
    private let clock Anim[float64]
    private let state World3DState = World3DState()
    private let sim World3DSimulation
    private var lastTime float64
    private var keyMask int32
    private var dragging bool
    private var ptr Point = Point{X: 0.5, Y: 0.5}
    private var pressure float64
    private var pointerDown bool

    public init() {
        clock = Animate(0.0)
        sim = World3DSimulation(state)
        clock.To(1000000000.0, (_, _, _) -> GalleryClockSimulation(0.0))
    }

    private func handleKey(e KeyEvent, down bool) bool {
        let bit = switch e.Key {
            case Key.W, Key.Up: 1
            case Key.S, Key.Down: 2
            case Key.A, Key.Left: 4
            case Key.D, Key.Right: 8
            case Key.R: 16
            default: 0
        }
        if bit == 0 {
            return false
        }
        e.PreventDefault()
        if down {
            e.StopPropagation()
        }
        if bit == 16 {
            if down {
                if state.IsTerminal() {
                    sim.Reset()
                } else {
                    sim.Reload()
                }
            }
        } else {
            keyMask = down ? (keyMask | bit) : (keyMask & ~bit)
        }
        return true
    }

    private func updatePointer(e PointerEvent) {
        ptr = GalleryTheme.PointerUv(Canvas, e)
        pressure = e.Pressure
    }

    protected override func Build() Blob {
        let time = clock.Value
        let dt = Math.Clamp(time - lastTime, 0.0, 0.1)
        lastTime = time
        let fwd = ((keyMask & 1) != 0 ? 1.0 : 0.0) - ((keyMask & 2) != 0 ? 1.0 : 0.0)
        let str = ((keyMask & 4) != 0 ? 1.0 : 0.0) - ((keyMask & 8) != 0 ? 1.0 : 0.0)
        sim.Step(Props.Playing ? dt : 0.0, fwd, str)
        if let fx = Props.Effect {
            let b = Canvas.BorderBox
            let flags = (state.Dead ? 1 : 0) | (state.Won ? 2 : 0) | (state.ReloadTimer > 0.0 ? 4 : 0)
            | (state.HitFlash > 0.0 ? 8 : 0) | (state.DryFlash > 0.0 ? 16 : 0)
            | ((state.MuzzleTimer > 0.0 || pointerDown) ? 32 : 0) | (state.DamageFlash > 0.0 ? 64 : 0)
            let reload = state.ReloadTimer > 0.0 ? 1.0 - state.ReloadTimer / 1.15 : 0.0
            fx.SetParameter(0, Vector4(float32(time), float32(b.Width), float32(b.Height), Props.Playing ? 1.0F : 0.0F))
            fx.SetParameter(1, Vector4(float32(ptr.X), float32(ptr.Y), float32(pressure), pointerDown ? 1.0F : 0.0F))
            fx.SetParameter(
                2,
                Vector4(
                    float32(state.CameraX),
                    float32(state.CameraY),
                    float32(Math.Cos(state.CameraAngle)),
                    float32(Math.Sin(state.CameraAngle))
                )
            )
            fx.SetParameter(
                3,
                Vector4(float32(Props.Fov), float32(Props.Contrast), float32(Props.Fog), float32(state.DefeatedMask))
            )
            fx.SetParameter(
                4,
                Vector4(
                    float32(Math.Clamp(state.Health / 100.0, 0.0, 1.0)),
                    float32(state.Ammo),
                    float32(state.ReserveAmmo),
                    float32(float64(flags) + Math.Clamp(reload, 0.0, 0.99))
                )
            )
            for i in 0 ... 3 {
                let k = i * 2
                fx.SetParameter(
                    5 + i,
                    Vector4(
                        float32(state.EnemyX[k]),
                        float32(state.EnemyY[k]),
                        float32(state.EnemyX[k + 1]),
                        float32(state.EnemyY[k + 1])
                    )
                )
            }
        }
        let overlays = List[Blob]()
        if state.Dead || state.Won {
            let dead = state.Dead
            overlays.Add(
                Column{
                    Position: PositionType.Absolute,
                    Left: 0,
                    Top: 0,
                    Width: GalleryTheme.Full,
                    Height: GalleryTheme.Full,
                    BackgroundColor: dead ? rgba(36, 0, 0, 180) : rgba(0, 36, 12, 180),
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.Center,
                    Text{
                        Content: dead ? "YOU DIED" : "SECTOR CLEARED",
                        FontSize: 56,
                        FontWeight: 900,
                        LetterSpacing: 4,
                        Color: dead ? rgb(255, 36, 24) : rgb(48, 240, 96),
                    },
                    Text{
                        Content: dead ? "PRESS R OR CLICK TO RESPAWN"
                        : "ALL DEMONS PURGED · PRESS R OR CLICK TO RESTART",
                        FontSize: 16,
                        FontWeight: 600,
                        LetterSpacing: 1.5,
                        Color: dead ? rgb(220, 220, 220) : rgb(200, 240, 210),
                        Margin: Edges{Top: 14},
                    },
                }
            )
        }
        let endPtr = (e PointerEvent) -> {
            dragging = false
            pointerDown = false
            pressure = 0.0
            e.ReleaseCapture()
        }
        return Container{
            Width: GalleryTheme.Full,
            AspectRatio: 16.0 / 9.0,
            Children: overlays,
            Handle: Canvas,
            BackgroundColor: GalleryTheme.SurfaceRaised,
            Shader: Props.Effect,
            Focusable: true,
            OnBlur: (_ FocusEvent) -> {
                keyMask = 0
                dragging = false
                pointerDown = false
            },
            OnPointerDown: (e PointerEvent) -> {
                Canvas.Focus()
                e.Capture()
                e.PreventDefault()
                dragging = true
                updatePointer(e)
                pointerDown = e.Button == PointerButton.Primary
                if pointerDown {
                    if state.IsTerminal() {
                        sim.Reset()
                        pointerDown = false
                    } else {
                        sim.TryFire()
                    }
                }
            },
            OnPointerMove: (e PointerEvent) -> {
                if dragging && !state.IsTerminal() {
                    state.CameraAngle += e.Delta.X * 0.008
                }
                updatePointer(e)
            },
            OnPointerUp: endPtr,
            OnPointerCancel: endPtr,
            OnKeyDown: (e KeyEvent) -> handleKey(e, true),
            OnKeyUp: (e KeyEvent) -> handleKey(e, false),
        }
    }
}
