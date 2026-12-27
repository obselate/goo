## Bind animated paint values

```gsharp
import Goo
import System

class AnimatedPanel : Cell {
    private let opacity Anim[float64]
    private let translation Anim[Point]
    private var dimmed bool

    init() {
        opacity = Animate(1.0)
        translation = Animate(Point{})
    }

    protected override func Build() Blob {
        let theme = Theme.Read()
        return Column{
            FlexGrow: 1,
            Padding: 24,
            Gap: 12,
            Container{
                Padding: 24,
                BorderRadius: 8,
                BackgroundColor: theme?.GetColor("surface", Color.Hex(0x1E2533)) ?? Color.Hex(0x1E2533),
                Animated: AnimatedStyle{
                    Opacity: opacity,
                    Translate: translation,
                },
                Text{Content: "Animated panel", FontSize: 20},
            },
            Button(() -> {
                dimmed = !dimmed
                let motion = Motion.Tween(TimeSpan.FromMilliseconds(220))
                translation.To(Point{X: if dimmed { 16.0 } else { 0.0 }}, motion)
                opacity.To(if dimmed { 0.25 } else { 1.0 }, motion)
            }){ Text("Animate panel") },
        }
    }
}
```

Use core `Goo` (`Application.Run(AnimatedPanel(), "Motion")`).

| Contract | Behavior |
| --- | --- |
| Value binding | `Animate(initial)` creates an owned `Anim[T]`. Binding it in `Animated: AnimatedStyle{ ... }` updates paint and transforms on the GPU with zero `Build` or layout work. Reading `anim.Value` inside `Build` subscribes and rebuilds only the reading `Cell`. |
| Channels | `AnimatedStyle` supports 27 channels: `Opacity`, `BackdropBlur`, `Translate`, `Rotate`, `Scale`, `ScaleX`, `ScaleY`, `BackgroundColor`, `Color`, `BorderColor`, `BorderTopColor`, `BorderRightColor`, `BorderBottomColor`, `BorderLeftColor`, `BorderStartColor`, `BorderEndColor`, `BorderRadius`, `OutlineColor`, `OutlineWidth`, `OutlineOffset`, `TextStrokeColor`, `TextStrokeWidth`, `Fill`, `Stroke`, `StrokeStart`, `StrokeEnd`, `DashOffset`. Inline text spans cannot bind `AnimatedStyle`. |
| Transforms | `Translate` takes `Anim[Point]` in pixels. `Scale` takes a uniform factor (`ScaleX` and `ScaleY` take axis factors). `Rotate` takes degrees. Other `Transform` components stay declared. |
| Precedence | An `AnimatedStyle` binding wins over the declared style value and `TransitionDuration`. Ticks do not run `Build` or layout. Inherited text colors reach descendants without their own declaration. |
| Rebinding | Keeping the same `Anim` preserves its binding. Removing a binding or disposing the `Anim` restores the latest declaration under normal transition rules. Pause and completion keep the value bound. Check `anim.IsRunning`. `anim.Seek(duration)` needs an active `Motion.Tween` and throws without one. |
| Lifetime | `Anim` and target belong to the same window. Removing the target releases the binding, not the `Anim`. `Snap(value)` stops the run and rebuilds each `Cell` that reads `Value`. In `Build`, the running build reads the new value. |
| Reduced motion | Uses normal `Anim` settlement. Custom simulations use the same bindings. |
| Infinite simulations | Override `Simulation.IsInfinite`. Fully clipped, offscreen, hidden or minimized targets skip ticks and resume at the current phase. |
| Unbound animations | An infinite `Anim` without `AnimatedStyle` bindings, `Build` reads, or an `onChange` callback requests no frames. |
| Finite simulations | `IsInfinite` defaults to false. Finite and unmarked custom simulations keep ticking and deliver completion. |

## Layout bounds simulations

`LayoutTransition(TimeSpan, easing)` interpolates application changes to computed x, y, width and height. Without an easing, it is linear.
Set `SimulationFactory` to supply a `Simulation` for each changed axis.
The factory receives the starting offset, target offset and incoming velocity.
An application retarget keeps the displayed bounds and passes sampled velocity to the replacement.

| Values | Owner |
| --- | --- |
| Application changes to computed position and size, including sibling and parent reflow | `LayoutTransition` |
| Declared lengths, spacing, colors, border radii and widths, opacity, shadows, typography and transforms | Style `TransitionProperties` |

The box paints at its interpolated size. Borders and radii are not stretched.
Single-line flex placement and absolute insets follow the visible sizes of the box and its children.
Position simulations animate only the change not explained by that placement.
Wrapped flex and custom layouts keep their target local placement.
Text is not scaled or reflowed on each motion frame. A clipping box clips its descendants
at its interpolated bounds. Hit testing, metrics and accessibility use the same geometry.
Style transitions compose with these bounds. A layout-valued style or Motion binding
uses its sampled layout directly. It does not start another bounds animation each tick.

| Cause | Bounds behavior |
| --- | --- |
| App state changes, authored declarations, logical text edits and explicit rebuilds | Animate the retained slot delta under the current environment. |
| Window or embedded viewport size, programmatic `Window.Size`, scale, DPI, fonts and image completion | Apply the new target at once. Keep any current application offset, velocity and clock. Do not call the factory. |
| Scroll, virtual realization, portal clamping and unattributed layout dirt | Apply at once. Do not start a transition. |
| One Build that reads both changed app state and changed window metrics | Treat the Build as one application commit. Its responsive output can animate. |

Scrolling and ancestor-only movement do not start a transition.

Spring equations belong to Goo.Animations or an app simulation. Core owns layout,
sampling and invalidation. The simulation must settle at the supplied target.
Reduced motion snaps to final layout and disposes active work.
Keep the same factory delegate while its policy stays the same.
