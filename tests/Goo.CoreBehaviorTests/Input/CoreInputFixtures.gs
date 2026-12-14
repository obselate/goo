package Goo

import System
import System.Collections.Generic
import Xunit

public class InputFixtures {
    @Fact
    public func NonmodalFocusScopePreservesExplicitOutsideFocusAcrossTreeRefresh() -> UiTestThread.Check(
        check_NonmodalFocusScopePreservesExplicitOutsideFocusAcrossTreeRefresh
    )

    private func check_NonmodalFocusScopePreservesExplicitOutsideFocusAcrossTreeRefresh() bool {
        let cell = NonmodalOutsideFocusCell{}
        let driver = InputFixtureDriver(cell, 360, 200)
        using let focusScope = cell.ScopeRoot.FocusScope(FocusScopeOptions{Modal: false})
        driver.Update()
        if driver.Input.FocusedNode() != cell.InsideButton.AttachedNodeFor(driver.Window) {
            return false
        }
        if !cell.Outside.Focus() || driver.Input.FocusedNode() != cell.Outside.AttachedNodeFor(driver.Window) {
            return false
        }
        cell.Bump()
        driver.Update()
        if driver.Input.FocusedNode() != cell.Outside.AttachedNodeFor(driver.Window) {
            return false
        }
        cell.DisableOutside()
        driver.Update()
        if driver.Input.FocusedNode() != cell.InsideButton.AttachedNodeFor(driver.Window) {
            return false
        }
        cell.EnableOutside()
        driver.Update()
        if !cell.Outside.Focus() || driver.Input.FocusedNode() != cell.Outside.AttachedNodeFor(driver.Window) {
            return false
        }
        using let modalScope = cell.ModalRoot.FocusScope(FocusScopeOptions{Modal: true})
        driver.Update()
        return driver.Input.FocusedNode() == cell.ModalButton.AttachedNodeFor(driver.Window)
    }

    @Fact
    public func WindowInputActivityObservesConsumedAndModalInputWithoutRebuilding() -> UiTestThread.Check(
        check_WindowInputActivityObservesConsumedAndModalInputWithoutRebuilding
    )

    private func check_WindowInputActivityObservesConsumedAndModalInputWithoutRebuilding() bool {
        let cell = InputActivityCell{}
        let driver = InputFixtureDriver(cell, 100, 100)
        let observed = List[WindowInputKind]()
        let handler Action[WindowInputKind] = (kind WindowInputKind) -> {
            observed.Add(kind)
        }
        var previewCalls int32
        var ordered = true
        driver.Window.InputActivity += handler
        let preview Func[Key, KeyModifiers, bool] = (key Key, modifiers KeyModifiers) -> {
            previewCalls++
            if observed.Count != previewCalls * 3 || observed[observed.Count - 1] != WindowInputKind.KeyDown {
                ordered = false
            }
            return true
        }
        driver.Window.Input.PreviewKeyPressed += preview
        let builds = cell.Builds
        for i in 0 ... 10 {
            driver.Input.QueuePointerPress(75.0F, 25.0F)
            driver.Input.QueuePointerRelease(75.0F, 25.0F)
            driver.Input.QueuePointerWheel(75.0F, 25.0F, 0.0F, -1.0F)
            driver.Input.QueueKeyPress(Key.A, KeyModifiers{})
            driver.Input.QueueKeyRelease(Key.A)
            driver.Drain()
        }
        if previewCalls != 10 || cell.Builds != builds {
            return false
        }
        using let focusScope = cell.ScopeHandle.FocusScope(FocusScopeOptions{Modal: true})
        for i in 0 ... 10 {
            driver.Input.QueuePointerPress(75.0F, 25.0F)
            driver.Input.QueuePointerRelease(75.0F, 25.0F)
            driver.Input.QueuePointerWheel(75.0F, 25.0F, 0.0F, -1.0F)
            driver.Input.QueueKeyPress(Key.A, KeyModifiers{})
            driver.Input.QueueKeyRelease(Key.A)
            driver.Drain()
        }
        if !ordered || observed.Count != 60 || previewCalls != 20 || cell.Builds != builds {
            return false
        }
        for i in 0 ... 20 {
            if observed[i * 3] != WindowInputKind.PointerDown
            || observed[i * 3 + 1] != WindowInputKind.Wheel
            || observed[i * 3 + 2] != WindowInputKind.KeyDown {
                return false
            }
        }
        driver.Input.QueuePointerPress(75.0F, 25.0F)
        driver.Input.QueuePointerWheel(75.0F, 25.0F, 0.0F, -1.0F)
        driver.Input.QueueKeyPress(Key.A, KeyModifiers{})
        if observed.Count != 63 {
            return false
        }
        driver.Input.Reset(driver.Window.Tree, driver.Resolver)
        driver.Update()
        if observed.Count != 63 || previewCalls != 20 || cell.Builds != builds {
            return false
        }
        driver.Window.InputActivity -= handler
        driver.Window.Input.PreviewKeyPressed -= preview
        driver.Input.QueuePointerPress(75.0F, 25.0F)
        driver.Input.QueuePointerRelease(75.0F, 25.0F)
        driver.Input.QueuePointerWheel(75.0F, 25.0F, 0.0F, -1.0F)
        driver.Input.QueueKeyPress(Key.A, KeyModifiers{})
        driver.Input.QueueKeyRelease(Key.A)
        driver.Drain()
        return observed.Count == 63 && cell.Builds == builds
    }

    @Fact
    public func KeyRepeatUsesCurrentModifiersWithoutRestartingDelay() -> UiTestThread.Check(
        check_KeyRepeatUsesCurrentModifiersWithoutRestartingDelay
    )

    private func check_KeyRepeatUsesCurrentModifiersWithoutRestartingDelay() bool {
        let resolver = Resolver{}
        let focus = FocusManager()
        let queue = InputEventQueue()
        let keyboard = KeyboardInput(focus, queue)
        let pointer = PointerInput(focus, queue)
        let text = TextInput(focus)
        var words int32
        var characters int32
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    if e.Is(Key.Backspace, KeyModifiers.Ctrl, true) {
                        words++
                        return true
                    }
                    if e.Is(Key.Backspace, KeyModifiers.None, true) {
                        characters++
                        return true
                    }
                    return false
                },
            }
        )
        focus.SetFocus(resolver, root)
        keyboard.Dispatch(
            KeyboardEvent{Kind: KeyboardEventKind.Press, Key: Key.Backspace, Modifiers: KeyModifiers.Ctrl},
            root,
            resolver,
            text,
            nil,
            0,
            pointer
        )
        keyboard.Step(0.3, 0, root, resolver, text, pointer)
        keyboard.Dispatch(
            KeyboardEvent{Kind: KeyboardEventKind.Release, Key: Key.ControlLeft},
            root,
            resolver,
            text,
            nil,
            0,
            pointer
        )
        keyboard.Step(0.11, 0, root, resolver, text, pointer)
        if words != 1 || characters != 1 {
            return false
        }
        keyboard.Dispatch(
            KeyboardEvent{Kind: KeyboardEventKind.Press, Key: Key.ControlLeft, Modifiers: KeyModifiers.Ctrl},
            root,
            resolver,
            text,
            nil,
            0,
            pointer
        )
        keyboard.Step(0.04, 0, root, resolver, text, pointer)
        if words != 2 || characters != 1 {
            return false
        }
        focus.SetFocus(resolver, nil)
        keyboard.Step(0.5, 0, root, resolver, text, pointer)
        return words == 2 && characters == 1
    }

    @Fact
    public func RoundedCornersRouteToUnderlyingNode() -> UiTestThread.Check(check_RoundedCornersRouteToUnderlyingNode)

    private func check_RoundedCornersRouteToUnderlyingNode() bool {
        var underneathClicks int32
        var roundedClicks int32
        let roundedTree = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 100,
                Button{
                    Position: PositionType.Absolute,
                    Width: 100,
                    Height: 100,
                    OnClick: () -> {
                        underneathClicks++
                    }
                },
                Button{
                    Position: PositionType.Absolute,
                    Width: 100,
                    Height: 100,
                    BorderRadius: 50,
                    OnClick: () -> {
                        roundedClicks++
                    }
                },
            }
        )
        Layout().Calculate(roundedTree, 100.0F, 100.0F)
        let rounded = roundedTree.Children[1]
        let underneath = roundedTree.Children[0]
        let roundedInput = InputCoordinator()
        let roundedResolver = Resolver{}
        let corners = []Point{Point{X: 1, Y: 1}, Point{X: 99, Y: 1}, Point{X: 1, Y: 99}, Point{X: 99, Y: 99}}
        for point in corners {
            if GooTestInternals.hitTopmost(roundedTree, float32(point.X), float32(point.Y)) != underneath {
                return false
            }
            if DiagnosticHitIndex(roundedTree).Hit(float32(point.X), float32(point.Y)) != underneath {
                return false
            }
            roundedInput.QueuePointerPress(float32(point.X), float32(point.Y))
            roundedInput.QueuePointerRelease(float32(point.X), float32(point.Y))
            roundedInput.Drain(roundedTree, roundedResolver, 0.0, nil)
        }
        roundedInput.QueuePointerPress(50.0F, 50.0F)
        roundedInput.QueuePointerRelease(50.0F, 50.0F)
        roundedInput.Drain(roundedTree, roundedResolver, 0.0, nil)
        if underneathClicks != 4 || roundedClicks != 1 {
            return false
        }
        rounded.BorderTopLeftRadius = 10
        if GooTestInternals.hitTopmost(roundedTree, 10.0F, 10.0F) != rounded
        || GooTestInternals.hitTopmost(roundedTree, 1.0F, 1.0F) != underneath {
            return false
        }
        return true
    }

    @Fact
    public func ReboundStorageRejectsPreviousInputLifetime() -> UiTestThread.Check(
        check_ReboundStorageRejectsPreviousInputLifetime
    )

    private func check_ReboundStorageRejectsPreviousInputLifetime() bool {
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        var incomingEvents int32
        var releases int32
        let root = reconciler.Mount(
            Container(){
                .Width: 100,
                .Height: 100,
                Button{
                    Width: 50,
                    Height: 40,
                    OnPointerDown: (event PointerEvent) -> {
                        event.Capture()
                    },
                    OnKeyDown: (e KeyEvent) -> e.Is(Key.Down),
                    OnKeyUp: (e KeyEvent) -> {
                        if e.Key == Key.Down {
                            releases++
                            return true
                        }
                        return false
                    }
                }
            }
        )
        Layout().Calculate(root, 100.0F, 100.0F)
        let node = root.Children[0]
        let input = InputCoordinator()
        input.QueuePointerMove(10.0F, 10.0F)
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueueKeyPress(Key.Down, KeyModifiers{})
        input.Drain(root, resolver, 0.0, nil)
        if input.FocusedNode() != node || !input.RetainsInteraction(node) {
            return false
        }
        let scopes = FocusScopeStack(Window{Root: InputActivityCell{}})
        let entry = FocusScopeEntry(FocusScope(scopes, 1), node, node, node, FocusScopeOptions{})
        NodeLifecycle.DisposeTree(node)
        if !node.TryBeginRebind() {
            return false
        }
        if reconciler.Diff(
            node,
            Button{
                Width: 50,
                Height: 40,
                Cursor: Cursor.Pointer,
                OnClick: () -> {
                    incomingEvents++
                },
                OnFocus: (_ FocusEvent) -> {
                    incomingEvents++
                },
                OnPointerLeave: (_ PointerEvent) -> {
                    incomingEvents++
                },
                OnPointerMove: (_ PointerEvent) -> {
                    incomingEvents++
                },
                OnPointerUp: (_ PointerEvent) -> {
                    incomingEvents++
                },
                OnKeyDown: (e KeyEvent) -> {
                    if e.Is(Key.Down) {
                        incomingEvents++
                        return true
                    }
                    return false
                },
                OnKeyUp: (e KeyEvent) -> {
                    if e.Key == Key.Down {
                        incomingEvents++
                        return true
                    }
                    return false
                }
            }
        ) != node {
            return false
        }
        if input.FocusedNode() != nil || input.CurrentCursor() != Cursor.Default
        || entry.Root != nil || entry.Previous != nil || entry.Initial != nil {
            return false
        }
        input.QueuePointerMove(90.0F, 90.0F)
        input.QueuePointerRelease(90.0F, 90.0F)
        input.QueueKeyRelease(Key.Down)
        input.Drain(root, resolver, 0.0, nil)
        return incomingEvents == 0 && releases == 0 && !input.RetainsInteraction(node)
    }

    @Fact
    public func HoverAloneDoesNotRetainRecyclableInteraction() -> UiTestThread.Check(
        check_HoverAloneDoesNotRetainRecyclableInteraction
    )

    private func check_HoverAloneDoesNotRetainRecyclableInteraction() bool {
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(
            Container(){
                .Width: 100,
                .Height: 100,
                Container{
                    Width: 50,
                    Height: 40,
                    OnPointerDown: (event PointerEvent) -> {
                        event.Capture()
                    }
                }
            }
        )
        Layout().Calculate(root, 100.0F, 100.0F)
        let node = root.Children[0]
        let input = InputCoordinator()
        input.QueuePointerMove(10.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        if input.RetainsInteraction(node) {
            return false
        }
        input.QueuePointerPress(10.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        if !input.RetainsInteraction(node) {
            return false
        }
        input.QueuePointerRelease(90.0F, 90.0F)
        input.Drain(root, resolver, 0.0, nil)
        return !input.RetainsInteraction(node)
    }

    @Fact
    public func TransformRoutesHitsAndLocalPositions() -> UiTestThread.Check(check_TransformRoutesHitsAndLocalPositions)

    private func check_TransformRoutesHitsAndLocalPositions() bool {
        let events = List[string]()
        let tree = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 20,
                Height: 20,
                Transform: Transform{TranslateX: 40},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
                OnPointerDown: (e PointerEvent) -> {
                    events.Add(e.Position.X.ToString() + ":" + e.Position.Y.ToString())
                },
                OnWheel: (e WheelEvent) -> {
                    events.Add("wheel:" + e.Position.X.ToString() + ":" + e.Position.Y.ToString())
                },
            }
        )
        Layout().Calculate(tree, 100.0F, 100.0F)
        if GooTestInternals.hitTopmost(tree, 45.0F, 5.0F) != tree || GooTestInternals.hitTopmost(
            tree,
            5.0F,
            5.0F
        ) != nil {
            return false
        }
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.QueuePointerPress(45.0F, 5.0F)
        input.QueuePointerWheel(45.0F, 5.0F, 0.0F, 1.0F)
        input.Drain(tree, resolver, 0.0, nil)
        if events.Count != 2 || events[0] != "5:5" || events[1] != "wheel:5:5" {
            return false
        }

        let nestedEvents = List[string]()
        let nested = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 20,
                .Height: 20,
                .Transform: Transform{TranslateX: 20},
                .TransformOriginX: Length.Percent(0),
                .TransformOriginY: Length.Percent(0),
                Container{
                    Width: 10,
                    Height: 10,
                    Transform: Transform{TranslateX: 10},
                    TransformOriginX: Length.Percent(0),
                    TransformOriginY: Length.Percent(0),
                    OnPointerDown: (e PointerEvent) -> {
                        nestedEvents.Add(e.Position.X.ToString() + ":" + e.Position.Y.ToString())
                    },
                },
            }
        )
        Layout().Calculate(nested, 100.0F, 100.0F)
        let nestedInput = InputCoordinator()
        nestedInput.QueuePointerPress(35.0F, 5.0F)
        nestedInput.Drain(nested, Resolver{}, 0.0, nil)
        if nestedEvents.Count != 1 || nestedEvents[0] != "5:5" {
            return false
        }

        let moving = Reconciler{Res: Resolver{}}.Mount(
            Container(){.Width: 20, .Height: 20, Container{Width: 10, Height: 10, OnClick: () -> { }}}
        )
        let movingChild = moving.Children[0]
        Layout().Calculate(moving, 100.0F, 100.0F)
        if !moving.HitContained {
            return false
        }
        Transforming.SetTranslateX(movingChild, 5)
        if moving.HitContained {
            return false
        }
        Layout().Calculate(moving, 100.0F, 100.0F)
        if moving.HitContained {
            return false
        }
        for offset in 20 ... 41 {
            Transforming.SetTranslateX(movingChild, offset)
            if GooTestInternals.hitTopmost(moving, float32(offset + 5), 5.0F) != movingChild {
                return false
            }
        }

        let singular = Reconciler{Res: Resolver{}}.Mount(
            Container{Width: 20, Height: 20, Transform: Transform{Scale: 0}, OnClick: () -> { },}
        )
        Layout().Calculate(singular, 100.0F, 100.0F)
        if GooTestInternals.hitTopmost(singular, 10.0F, 10.0F) != nil {
            return false
        }

        let shape = Reconciler{Res: Resolver{}}.Mount(
            Shape{
                Width: 100,
                Height: 100,
                Path: VectorPath.Circle(),
                Transform: Transform{TranslateX: 50},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
                OnClick: () -> { },
            }
        )
        Layout().Calculate(shape, 200.0F, 100.0F)
        if GooTestInternals.hitTopmost(shape, 100.0F, 50.0F) != shape
        || GooTestInternals.hitTopmost(shape, 55.0F, 5.0F) != nil {
            return false
        }

        let capturedEvents = List[string]()
        let captured = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 20,
                Height: 20,
                Transform: Transform{TranslateX: 40},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
                OnPointerDown: (e PointerEvent) -> {
                    e.Capture()
                },
                OnPointerMove: (e PointerEvent) -> {
                    capturedEvents.Add(e.Position.X.ToString() + ":" + e.Delta.X.ToString())
                },
            }
        )
        Layout().Calculate(captured, 100.0F, 100.0F)
        let capturedInput = InputCoordinator()
        capturedInput.QueuePointerPress(45.0F, 5.0F)
        capturedInput.QueuePointerMove(65.0F, 5.0F)
        capturedInput.Drain(captured, Resolver{}, 0.0, nil)
        if capturedEvents.Count != 1 || capturedEvents[0] != "25:20" {
            return false
        }

        let scaledEvents = List[string]()
        let scaledInput = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 20,
                Height: 20,
                Transform: Transform{TranslateX: 40, Scale: 2},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
                OnPointerMove: (e PointerEvent) -> {
                    scaledEvents.Add(e.Position.X.ToString() + ":" + e.Delta.X.ToString())
                },
            }
        )
        Layout().Calculate(scaledInput, 100.0F, 100.0F)
        let scaledPointer = InputCoordinator()
        scaledPointer.QueuePointerMove(45.0F, 5.0F)
        scaledPointer.QueuePointerMove(65.0F, 5.0F)
        scaledPointer.Drain(scaledInput, Resolver{}, 0.0, nil)
        if scaledEvents.Count != 2 || scaledEvents[1] != "12.5:10" {
            return false
        }

        let rotatedEvents = List[PointerEvent]()
        let rotatedInput = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 20,
                Height: 10,
                Transform: Transform{TranslateX: 20, Rotate: 90},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
                OnPointerMove: (e PointerEvent) -> {
                    rotatedEvents.Add(e)
                },
            }
        )
        Layout().Calculate(rotatedInput, 100.0F, 100.0F)
        let rotatedPointer = InputCoordinator()
        rotatedPointer.QueuePointerMove(15.0F, 5.0F)
        rotatedPointer.QueuePointerMove(15.0F, 15.0F)
        rotatedPointer.Drain(rotatedInput, Resolver{}, 0.0, nil)
        if rotatedEvents.Count != 2 {
            return false
        }
        let rotatedEvent = rotatedEvents[1]
        if Math.Abs(rotatedEvent.Position.X - 15.0) > 0.001
        || Math.Abs(rotatedEvent.Position.Y - 5.0) > 0.001
        || Math.Abs(rotatedEvent.Delta.X - 10.0) > 0.001
        || Math.Abs(rotatedEvent.Delta.Y) > 0.001 {
            return false
        }

        let entry = Reconciler{Res: Resolver{}}.Mount(
            TextEntry{
                Value: "WW",
                Width: 200,
                Height: 30,
                FontSize: 20,
                Transform: Transform{TranslateX: 40},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
            }
        )
        Layout().Calculate(entry, 240.0F, 40.0F)
        let metrics = TextMetrics()
        let entryShape = metrics.BufferShape(entry)
        let origin = metrics.EntryOriginX(entry, entryShape)
        let gap = entryShape.CaretX(1, int32(TextAffinity.Downstream))
        let entryInput = InputCoordinator()
        entryInput.QueuePointerPress(40.0F + origin + gap, entry.Rect.Y + entry.Rect.H * 0.5F)
        entryInput.Drain(entry, Resolver{}, 0.0, nil)
        return entry.Caret == 1
    }

    @Fact
    public func ShapeStrokeHitChangesInvalidateInputContract() -> UiTestThread.Check(
        check_ShapeStrokeHitChangesInvalidateInputContract
    )

    private func check_ShapeStrokeHitChangesInvalidateInputContract() bool {
        let path = VectorPath.Line(0.0, 0.0, 1.0, 1.0)
        let red = Color.Rgb(255, 0, 0)
        let solid = inputShape(path, StrokeCap.Butt, StrokeJoin.Miter, 4.0, nil, red)
        if shapeDiffHasInput(solid, inputShape(path, StrokeCap.Butt, StrokeJoin.Miter, 4.0, nil, red)) {
            return false
        }
        if !shapeDiffHasInput(solid, inputShape(path, StrokeCap.Round, StrokeJoin.Miter, 4.0, nil, red)) {
            return false
        }
        if !shapeDiffHasInput(solid, inputShape(path, StrokeCap.Butt, StrokeJoin.Bevel, 4.0, nil, red)) {
            return false
        }
        if !shapeDiffHasInput(solid, inputShape(path, StrokeCap.Butt, StrokeJoin.Miter, 2.0, nil, red)) {
            return false
        }
        if !shapeDiffHasInput(
            solid,
            inputShape(path, StrokeCap.Butt, StrokeJoin.Miter, 4.0, []float64{4.0, 2.0}, red)
        ) {
            return false
        }
        return shapeDiffHasInput(solid, inputShape(path, StrokeCap.Butt, StrokeJoin.Miter, 4.0, nil, Color.Transparent))
    }

    private func inputShape(
        path VectorPath,
        cap StrokeCap,
        join StrokeJoin,
        miterLimit float64,
        dashes IReadOnlyList[float64]?,
        color Color
    ) Shape -> Shape{
        Width: 100,
        Height: 100,
        Path: path,
        Stroke: Stroke(color, 8.0, cap, join, miterLimit, dashes: dashes),
    }

    private func shapeDiffHasInput(before Shape, after Shape) bool {
        let node = Reconciler{Res: Resolver{}}.Mount(before)
        let reconciler = Reconciler{Res: Resolver{}}
        reconciler.Diff(node, after)
        return (int32(reconciler.Effects) & int32(ReconcileEffects.Input)) != 0
    }

    @Fact
    public func EntryBufferShapeIsRetainedAcrossReads() -> UiTestThread.Check(
        check_EntryBufferShapeIsRetainedAcrossReads
    )

    private func check_EntryBufferShapeIsRetainedAcrossReads() bool {
        let entry = Reconciler{Res: Resolver{}}.Mount(TextEntry{Value: "abc", Width: 200, Height: 30, FontSize: 20,})
        Layout().Calculate(entry, 240.0F, 40.0F)
        let metrics = TextMetrics()
        let first = metrics.BufferShape(entry)
        let second = metrics.BufferShape(entry)
        if first != second {
            return false
        }
        entry.Buffer = "abcd"
        let third = metrics.BufferShape(entry)
        return second != third
    }

    @Fact
    public func PointerDrainConsumesThrowingEventOnceAndRetainsRest() -> UiTestThread.Check(
        check_PointerDrainConsumesThrowingEventOnceAndRetainsRest
    )

    private func check_PointerDrainConsumesThrowingEventOnceAndRetainsRest() bool {
        let events = List[string]()
        var throwNext = true
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100.0,
                Height: 30.0,
                OnPointerMove: (e PointerEvent) -> {
                    events.Add(int32(e.WindowPosition.X).ToString())
                    if throwNext {
                        throwNext = false
                        throw InvalidOperationException("pointer queue")
                    }
                },
            }
        )
        Layout().Calculate(root, 100.0F, 30.0F)
        let input = InputCoordinator()
        input.QueuePointerMove(10.0F, 10.0F)
        input.QueuePointerMove(20.0F, 10.0F)
        input.QueuePointerMove(30.0F, 10.0F)
        var threw = false
        try {
            input.Drain(root, Resolver{}, 0.0, nil)
        } catch (e Exception) {
            threw = true
        }
        if !threw || events.Count != 1 || events[0] != "10" {
            return false
        }
        input.Drain(root, Resolver{}, 0.0, nil)
        if events.Count != 3 || events[1] != "20" || events[2] != "30" {
            return false
        }
        input.Drain(root, Resolver{}, 0.0, nil)
        return events.Count == 3
    }

    @Fact
    public func KeyboardDrainConsumesThrowingEventOnceAndRetainsRest() -> UiTestThread.Check(
        check_KeyboardDrainConsumesThrowingEventOnceAndRetainsRest
    )

    private func check_KeyboardDrainConsumesThrowingEventOnceAndRetainsRest() bool {
        let keyboard = InputCoordinator()
        let seen = List[Key]()
        var throwNext = true
        let onKeyPress(Key, KeyModifiers) -> void = (key Key, modifiers KeyModifiers) -> {
            seen.Add(key)
            if throwNext {
                throwNext = false
                throw InvalidOperationException("keyboard queue")
            }
        }
        keyboard.QueueKeyPress(Key.A, KeyModifiers{})
        keyboard.QueueKeyPress(Key.B, KeyModifiers{})
        keyboard.QueueKeyPress(Key.C, KeyModifiers{})
        var threw = false
        try {
            keyboard.Drain(nil, Resolver{}, 0.0, onKeyPress)
        } catch (e Exception) {
            threw = true
        }
        if !threw || seen.Count != 1 || seen[0] != Key.A {
            return false
        }
        keyboard.Drain(nil, Resolver{}, 0.0, onKeyPress)
        if seen.Count != 3 || seen[1] != Key.B || seen[2] != Key.C {
            return false
        }
        keyboard.Drain(nil, Resolver{}, 0.0, onKeyPress)
        return seen.Count == 3
    }

    @Fact
    public func KeyboardRepeatCancelsWhenFocusedEntryBecomesUnavailable() -> UiTestThread.Check(
        check_KeyboardRepeatCancelsWhenFocusedEntryBecomesUnavailable
    )

    private func check_KeyboardRepeatCancelsWhenFocusedEntryBecomesUnavailable() bool {
        let cell = InputDisableFocusedEntryCell{}
        let driver = InputFixtureDriver(cell, 200, 50)
        driver.Press(10.0F, 10.0F)
        driver.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        driver.Drain()
        if driver.Input.NextTickDeadlineSeconds() > 0.41 {
            return false
        }
        cell.Disable()
        driver.Update()
        return driver.Input.NextTickDeadlineSeconds() >= 0.99
    }

    @Fact
    public func SyntheticHeldBindingRequestsSchedulerTick() -> UiTestThread.Check(
        check_SyntheticHeldBindingRequestsSchedulerTick
    )

    private func check_SyntheticHeldBindingRequestsSchedulerTick() bool {
        var presses int32
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    if e.Is(Key.Down, KeyModifiers.None, true) {
                        presses++
                        return true
                    }
                    return false
                },
            }
        )
        let resolver = Resolver{}
        let input = InputCoordinator()
        if !input.FocusElement(resolver, root) {
            throw InvalidOperationException("synthetic repeat focus")
        }
        input.QueueKeyPress(Key.Down, KeyModifiers{})
        input.Drain(root, resolver, 0.0, nil)
        if presses != 1 {
            throw InvalidOperationException("synthetic initial press: " + presses.ToString())
        }
        if input.NextTickDeadlineSeconds(0.39) <= 0.0 {
            throw InvalidOperationException("synthetic early deadline")
        }
        if input.NextTickDeadlineSeconds(0.41) > 0.0 {
            throw InvalidOperationException("synthetic due deadline: " + input.NextTickDeadlineSeconds(0.41).ToString())
        }
        input.Step(root, resolver, 0.41)
        if presses != 2 {
            throw InvalidOperationException("synthetic repeated press: " + presses.ToString())
        }
        input.QueueKeyRelease(Key.Down)
        input.Drain(root, resolver, 0.0, nil)
        return input.NextTickDeadlineSeconds(0.0) >= 0.99
    }

    @Fact
    public func PreventedHeldKeyRepeatsUntilReleased() -> UiTestThread.Check(check_PreventedHeldKeyRepeatsUntilReleased)

    private func check_PreventedHeldKeyRepeatsUntilReleased() bool {
        var presses int32
        var repeats int32
        var defaults int32
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Focusable: true,
                OnKeyDown: (event KeyEvent) -> {
                    presses++
                    if event.Repeat {
                        repeats++
                    }
                    event.PreventDefault()
                    return false
                },
            }
        )
        let resolver = Resolver{}
        let input = InputCoordinator()
        if !input.FocusElement(resolver, root) {
            return false
        }
        input.QueueKeyPress(Key.Down, KeyModifiers{})
        input.Drain(root, resolver, 0.0, nil)
        for tick in 0 ... 100 {
            input.Step(root, resolver, 0.01)
        }
        input.QueueKeyRelease(Key.Down)
        input.Drain(root, resolver, 0.0, nil)
        let heldPresses = presses
        input.Step(root, resolver, 1.0)
        return presses == 17 && repeats == 16 && defaults == 0 && presses == heldPresses
        && input.NextTickDeadlineSeconds() >= 0.99
    }

    @Fact
    public func SyntheticHeldBindingSurvivesAutoFocusRebuild() -> UiTestThread.Check(
        check_SyntheticHeldBindingSurvivesAutoFocusRebuild
    )

    private func check_SyntheticHeldBindingSurvivesAutoFocusRebuild() bool {
        let cell = InputSyntheticRepeatCell{}
        let driver = InputFixtureDriver(cell, 100, 30)
        guard let root = driver.Window.Tree else {
            return false
        }
        if driver.Input.FocusedNode() != root || cell.FocusCalls != 1 {
            return false
        }
        driver.Input.QueueKeyPress(Key.Down, KeyModifiers{})
        driver.Drain()
        if cell.Presses != 1 || driver.Window.Tree != root || driver.Input.FocusedNode() != root
        || cell.FocusCalls != 1 || cell.BlurCalls != 0 {
            return false
        }
        driver.Input.Step(driver.Window.Tree, driver.Resolver, 0.41)
        driver.Update()
        if cell.Presses != 2 || driver.Window.Tree != root || driver.Input.FocusedNode() != root
        || cell.FocusCalls != 1 || cell.BlurCalls != 0 {
            return false
        }
        driver.Input.QueueKeyRelease(Key.Down)
        driver.Drain()
        return cell.Presses == 2 && driver.Input.NextTickDeadlineSeconds() >= 0.99
    }

    @Fact
    public func PointerLifecycleBubblesStopsAndReportsAllMouseButtons() -> UiTestThread.Check(
        check_PointerLifecycleBubblesStopsAndReportsAllMouseButtons
    )

    private func check_PointerLifecycleBubblesStopsAndReportsAllMouseButtons() bool {
        let events = List[string]()
        let cell = InputPointerLifecycleCell{Events: events}
        let driver = InputFixtureDriver(cell, 100, 100)
        let modifiers = (KeyModifiers.Alt | KeyModifiers.Shift | KeyModifiers.Ctrl | KeyModifiers.Super)

        driver.Input.QueuePointerPress(35.0F, 37.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(35.0F, 37.0F, PointerButton.Secondary, modifiers)
        driver.Input.QueuePointerMove(38.0F, 41.0F, modifiers)
        driver.Input.QueuePointerRelease(38.0F, 41.0F, PointerButton.Secondary, modifiers)
        driver.Input.QueuePointerPress(38.0F, 41.0F, PointerButton.Middle, modifiers)
        driver.Input.QueuePointerRelease(38.0F, 41.0F, PointerButton.Middle, modifiers)
        driver.Input.QueuePointerPress(38.0F, 41.0F, PointerButton.Back, modifiers)
        driver.Input.QueuePointerRelease(38.0F, 41.0F, PointerButton.Back, modifiers)
        driver.Input.QueuePointerPress(38.0F, 41.0F, PointerButton.Forward, modifiers)
        driver.Input.QueuePointerRelease(38.0F, 41.0F, PointerButton.Forward, modifiers)
        driver.Input.QueuePointerRelease(38.0F, 41.0F, PointerButton.Primary, modifiers)
        driver.Drain()

        let expected = []string{
            "down:leaf:1:1:20:20:35:37:0:0:1111",
            "down:mid:1:1:25:27:35:37:0:0:1111",
            "down:root:1:1:35:37:35:37:0:0:1111",
            "down:leaf:2:3:20:20:35:37:0:0:1111",
            "move:leaf:0:3:23:24:38:41:3:4:1111",
            "move:mid:0:3:28:31:38:41:3:4:1111",
            "move:root:0:3:38:41:38:41:3:4:1111",
            "up:leaf:2:1:23:24:38:41:0:0:1111",
            "up:mid:2:1:28:31:38:41:0:0:1111",
            "up:root:2:1:38:41:38:41:0:0:1111",
            "down:leaf:3:5:23:24:38:41:0:0:1111",
            "down:mid:3:5:28:31:38:41:0:0:1111",
            "down:root:3:5:38:41:38:41:0:0:1111",
            "up:leaf:3:1:23:24:38:41:0:0:1111",
            "up:mid:3:1:28:31:38:41:0:0:1111",
            "up:root:3:1:38:41:38:41:0:0:1111",
            "down:leaf:4:9:23:24:38:41:0:0:1111",
            "down:mid:4:9:28:31:38:41:0:0:1111",
            "down:root:4:9:38:41:38:41:0:0:1111",
            "up:leaf:4:1:23:24:38:41:0:0:1111",
            "up:mid:4:1:28:31:38:41:0:0:1111",
            "up:root:4:1:38:41:38:41:0:0:1111",
            "down:leaf:5:17:23:24:38:41:0:0:1111",
            "down:mid:5:17:28:31:38:41:0:0:1111",
            "down:root:5:17:38:41:38:41:0:0:1111",
            "up:leaf:5:1:23:24:38:41:0:0:1111",
            "up:mid:5:1:28:31:38:41:0:0:1111",
            "up:root:5:1:38:41:38:41:0:0:1111",
            "up:leaf:1:0:23:24:38:41:0:0:1111",
            "up:mid:1:0:28:31:38:41:0:0:1111",
            "up:root:1:0:38:41:38:41:0:0:1111",
        }
        if events.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        return cell.Clicks == 0
    }

    @Fact
    public func PointerCaptureRoutesMiddleDragUntilRelease() -> UiTestThread.Check(
        check_PointerCaptureRoutesMiddleDragUntilRelease
    )

    private func check_PointerCaptureRoutesMiddleDragUntilRelease() bool {
        let events = List[string]()
        let cell = InputPointerCaptureCell{Events: events}
        let driver = InputFixtureDriver(cell, 200, 100)

        driver.PointerDown(25.0F, 25.0F, PointerButton.Middle)
        driver.Input.QueuePointerMove(125.0F, 25.0F, KeyModifiers{})
        driver.PointerUp(125.0F, 25.0F, PointerButton.Middle)
        driver.Input.QueuePointerMove(125.0F, 25.0F, KeyModifiers{})
        driver.Drain()

        cell.ReleaseOnCapturedMove = true
        driver.PointerDown(25.0F, 25.0F, PointerButton.Middle)
        driver.Input.QueuePointerMove(125.0F, 25.0F, KeyModifiers{})
        driver.Input.QueuePointerMove(125.0F, 25.0F, KeyModifiers{})
        driver.PointerUp(125.0F, 25.0F, PointerButton.Middle)
        driver.Drain()

        let expected = []string{
            "down:child",
            "down:root",
            "move:child",
            "move:root",
            "up:child",
            "up:root",
            "move:sibling",
            "move:root",
            "down:child",
            "down:root",
            "move:child",
            "move:root",
            "move:sibling",
            "move:root",
            "up:sibling",
            "up:root",
        }
        if events.Count != expected.Length || cell.Clicks != 0 {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        return true
    }

    @Fact
    public func PointerIdentityKeepsContactsIndependent() -> UiTestThread.Check(
        check_PointerIdentityKeepsContactsIndependent
    )

    private func check_PointerIdentityKeepsContactsIndependent() bool {
        let events = List[string]()
        let cell = InputMultiPointerCell{Events: events}
        let driver = InputFixtureDriver(cell, 200, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerPress(101, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(202, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        guard let pressed = driver.Window.Tree else {
            return false
        }
        if !pressed.Pressed || !pressed.Children[0].Pressed || !pressed.Children[1].Pressed {
            return false
        }
        driver.Input.QueuePointerMove(101, PointerDevice.Touch, 175.0F, 25.0F, modifiers)
        driver.Input.QueuePointerMove(202, PointerDevice.Touch, 25.0F, 25.0F, modifiers)
        driver.Input.QueuePointerCancel(202, PointerDevice.Touch)
        driver.Drain()
        guard let canceled = driver.Window.Tree else {
            return false
        }
        if !canceled.Pressed || !canceled.Children[0].Pressed || canceled.Children[1].Pressed
        || !canceled.Children[0].Focused {
            return false
        }
        driver.Input.QueuePointerMove(101, PointerDevice.Touch, 175.0F, 25.0F, modifiers)
        driver.Input.QueuePointerRelease(101, PointerDevice.Touch, 175.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        guard let released = driver.Window.Tree else {
            return false
        }
        if released.Pressed || released.Children[0].Pressed || released.Children[1].Pressed {
            return false
        }
        return containsPointerEvent(events, "move:left:101:Touch")
        && containsPointerEvent(events, "move:right:202:Touch")
        && containsPointerEvent(events, "cancel:right:202:Touch")
        && containsPointerEvent(events, "up:left:101:Touch")
    }

    @Fact
    public func MouseRemainsPrimaryWhileTouchIsHeld() -> UiTestThread.Check(check_MouseRemainsPrimaryWhileTouchIsHeld)

    private func check_MouseRemainsPrimaryWhileTouchIsHeld() bool {
        let events = List[string]()
        let cell = InputMultiPointerCell{Events: events}
        let driver = InputFixtureDriver(cell, 200, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerPress(101, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(0, PointerDevice.Mouse, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(0, PointerDevice.Mouse, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        driver.Input.QueuePointerCancel(101, PointerDevice.Touch)
        driver.Drain()
        guard let tree = driver.Window.Tree else {
            return false
        }
        return cell.RightClicks == 1 && tree.Children[1].Focused
        && containsPointerEvent(events, "down:right:0:Mouse")
    }

    @Fact
    public func PenIdentityIsDistinctFromTouchIdentity() -> UiTestThread.Check(
        check_PenIdentityIsDistinctFromTouchIdentity
    )

    private func check_PenIdentityIsDistinctFromTouchIdentity() bool {
        let events = List[string]()
        let cell = InputMultiPointerCell{Events: events}
        let driver = InputFixtureDriver(cell, 200, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerPress(41, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(41, PointerDevice.Pen, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerMove(41, PointerDevice.Touch, 175.0F, 25.0F, modifiers)
        driver.Input.QueuePointerMove(41, PointerDevice.Pen, 25.0F, 25.0F, modifiers)
        driver.Input.QueuePointerRelease(41, PointerDevice.Pen, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerCancel(41, PointerDevice.Touch)
        driver.Drain()
        return containsPointerEvent(events, "down:left:41:Touch")
        && containsPointerEvent(events, "down:right:41:Pen")
        && containsPointerEvent(events, "move:left:41:Touch")
        && containsPointerEvent(events, "move:right:41:Pen")
        && containsPointerEvent(events, "up:right:41:Pen")
        && containsPointerEvent(events, "cancel:left:41:Touch")
    }

    @Fact
    public func TouchCancelRetainsPreexistingFocus() -> UiTestThread.Check(check_TouchCancelRetainsPreexistingFocus)

    private func check_TouchCancelRetainsPreexistingFocus() bool {
        let cell = InputMultiPointerCell{Events: List[string]()}
        let driver = InputFixtureDriver(cell, 200, 100)
        guard let tree = driver.Window.Tree else {
            return false
        }
        let left = tree.Children[0]
        if !driver.Input.FocusElement(driver.Resolver, left) {
            return false
        }
        driver.Input.QueuePointerPress(101, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueuePointerCancel(101, PointerDevice.Touch)
        driver.Drain()
        guard let updated = driver.Window.Tree else {
            return false
        }
        return updated.Children[0].Focused && !updated.Children[1].Focused
    }

    @Fact
    public func TouchPrimaryWaitsForAllContactsToEnd() -> UiTestThread.Check(check_TouchPrimaryWaitsForAllContactsToEnd)

    private func check_TouchPrimaryWaitsForAllContactsToEnd() bool {
        let events = List[string]()
        let cell = InputMultiPointerCell{Events: events}
        let driver = InputFixtureDriver(cell, 200, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerPress(1, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(2, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(1, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(3, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(3, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(2, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        guard let tree = driver.Window.Tree else {
            return false
        }
        if cell.LeftClicks != 1 || cell.RightClicks != 0 || !tree.Children[0].Focused
        || !containsPointerEvent(events, "down:right:3:Touch")
        || !containsPointerEvent(events, "up:right:3:Touch") {
            return false
        }
        driver.Input.QueuePointerPress(4, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(4, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        guard let restarted = driver.Window.Tree else {
            return false
        }
        return cell.RightClicks == 1 && restarted.Children[1].Focused
    }

    @Fact
    public func PointerResetStartsTheNextTouchSequence() -> UiTestThread.Check(
        check_PointerResetStartsTheNextTouchSequence
    )

    private func check_PointerResetStartsTheNextTouchSequence() bool {
        let cell = InputMultiPointerCell{Events: List[string]()}
        let driver = InputFixtureDriver(cell, 200, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerPress(1, PointerDevice.Touch, 25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        driver.Input.Reset(driver.Window.Tree, driver.Resolver)
        driver.Update()
        driver.Input.QueuePointerPress(2, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(2, PointerDevice.Touch, 125.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        guard let tree = driver.Window.Tree else {
            return false
        }
        return cell.RightClicks == 1 && tree.Children[1].Focused
    }

    @Fact
    public func PenHoverKeepsContactStateUntilCancel() -> UiTestThread.Check(check_PenHoverKeepsContactStateUntilCancel)

    private func check_PenHoverKeepsContactStateUntilCancel() bool {
        let events = List[string]()
        let driver = InputFixtureDriver(InputPenHoverCell{Events: events}, 100, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerMove(91, PointerDevice.Pen, 20.0F, 20.0F, modifiers)
        driver.Input.QueuePointerPress(91, PointerDevice.Pen, 25.0F, 20.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(91, PointerDevice.Pen, 25.0F, 20.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerMove(91, PointerDevice.Pen, 35.0F, 20.0F, modifiers)
        driver.Drain()
        if events.Count != 2 || events[0] != "91:Pen:0:0:0" || events[1] != "91:Pen:10:0:0" {
            return false
        }
        driver.Input.QueuePointerCancel(91, PointerDevice.Pen)
        driver.Input.QueuePointerMove(91, PointerDevice.Pen, 45.0F, 20.0F, modifiers)
        driver.Drain()
        return events.Count == 3 && events[2] == "91:Pen:0:0:0"
    }

    @Fact
    public func PointerPrimaryAndPressureContract() -> UiTestThread.Check(check_PointerPrimaryAndPressureContract)

    private func check_PointerPrimaryAndPressureContract() bool {
        let events = List[PointerEvent]()
        let driver = InputFixtureDriver(InputPointerPressureCell{Events: events}, 100, 100)
        let modifiers = KeyModifiers{}
        driver.Input.QueuePointerPress(1, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.2F)
        driver.Input.QueuePointerPress(2, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.3F)
        driver.Input.QueuePointerMove(2, PointerDevice.Touch, 20.0F, 10.0F, modifiers, 0.4F)
        driver.Input.QueuePointerRelease(1, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.5F)
        driver.Input.QueuePointerPress(3, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.6F)
        driver.Input.QueuePointerRelease(2, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.7F)
        driver.Input.QueuePointerRelease(3, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.8F)
        driver.Input.QueuePointerPress(4, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.9F)
        driver.Input.QueuePointerRelease(4, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, modifiers, 1.0F)
        driver.Input.QueuePointerPress(41, PointerDevice.Pen, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.1F)
        driver.Input.QueuePointerPress(42, PointerDevice.Pen, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.2F)
        driver.Input.QueuePointerRelease(41, PointerDevice.Pen, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.3F)
        driver.Input.QueuePointerRelease(42, PointerDevice.Pen, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.4F)
        driver.Input.QueuePointerPress(43, PointerDevice.Pen, 10.0F, 10.0F, PointerButton.Primary, modifiers, 0.5F)
        driver.Input.QueuePointerPress(10.0F, 10.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerPress(10.0F, 10.0F, PointerButton.Secondary, modifiers)
        driver.Input.QueuePointerRelease(10.0F, 10.0F, PointerButton.Primary, modifiers)
        driver.Input.QueuePointerRelease(10.0F, 10.0F, PointerButton.Secondary, modifiers)
        driver.Drain()
        return events.Count == 18
        && pointerState(events[0], 1, PointerDevice.Touch, true, 0.2)
        && pointerState(events[1], 2, PointerDevice.Touch, false, 0.3)
        && pointerState(events[2], 2, PointerDevice.Touch, false, 0.4)
        && pointerState(events[3], 1, PointerDevice.Touch, true, 0.5)
        && pointerState(events[4], 3, PointerDevice.Touch, false, 0.6)
        && pointerState(events[5], 2, PointerDevice.Touch, false, 0.7)
        && pointerState(events[6], 3, PointerDevice.Touch, false, 0.8)
        && pointerState(events[7], 4, PointerDevice.Touch, true, 0.9)
        && pointerState(events[8], 4, PointerDevice.Touch, true, 1.0)
        && pointerState(events[9], 41, PointerDevice.Pen, true, 0.1)
        && pointerState(events[10], 42, PointerDevice.Pen, false, 0.2)
        && pointerState(events[11], 41, PointerDevice.Pen, true, 0.3)
        && pointerState(events[12], 42, PointerDevice.Pen, false, 0.4)
        && pointerState(events[13], 43, PointerDevice.Pen, true, 0.5)
        && pointerState(events[14], 0, PointerDevice.Mouse, true, 1.0)
        && pointerState(events[15], 0, PointerDevice.Mouse, true, 1.0)
        && pointerState(events[16], 0, PointerDevice.Mouse, true, 0.0)
        && pointerState(events[17], 0, PointerDevice.Mouse, true, 0.0)
    }

    @Fact
    public func PointerHoverLifecycleOrderAndFailureContract() -> UiTestThread.Check(
        check_PointerHoverLifecycleOrderAndFailureContract
    )

    private func check_PointerHoverLifecycleOrderAndFailureContract() bool {
        if !hoverSiblingOrder() || !hoverUnavailableOrder(1, false) || !hoverUnavailableOrder(2, true)
        || !hoverUnavailableOrder(3, false) || !hoverFocusLossOrder() || !hoverTransformOrder() {
            return false
        }
        let events = List[string]()
        let cell = InputPointerHoverLifecycleCell{Events: events, ThrowOnEnter: true}
        let driver = InputFixtureDriver(cell, 200, 100)
        var threw = false
        try {
            driver.Move(25.0F, 25.0F)
        } catch (error Exception) {
            threw = true
        }
        guard let afterThrow = driver.Window.Tree else {
            return false
        }
        if !threw || !afterThrow.Hovered || !afterThrow.Children[0].Hovered {
            return false
        }
        cell.ThrowOnEnter = false
        driver.Move(25.0F, 25.0F)
        guard let recovered = driver.Window.Tree else {
            return false
        }
        return recovered.Hovered && recovered.Children[0].Hovered
        && events.Count == 3 && events[0] == "enter:root" && events[1] == "enter:ancestor"
        && events[2] == "enter:leaf"
    }

    private func hoverSiblingOrder() bool {
        let events = List[string]()
        let driver = InputFixtureDriver(InputPointerHoverLifecycleCell{Events: events}, 200, 100)
        driver.Move(25.0F, 25.0F)
        driver.Move(125.0F, 25.0F)
        return equalEvents(
            events,
            []string{"enter:root", "enter:ancestor", "enter:leaf", "leave:leaf", "leave:ancestor", "enter:sibling",}
        )
    }

    private func hoverUnavailableOrder(cause int32, leavesRoot bool) bool {
        let events = List[string]()
        let cell = InputPointerHoverLifecycleCell{Events: events}
        let driver = InputFixtureDriver(cell, 200, 100)
        driver.Move(25.0F, 25.0F)
        cell.Cause = cause
        cell.RequestRebuild()
        driver.Update()
        let expected = leavesRoot ? []string{
            "enter:root",
            "enter:ancestor",
            "enter:leaf",
            "leave:leaf",
            "leave:ancestor",
            "leave:root",
        } : []string{"enter:root", "enter:ancestor", "enter:leaf", "leave:leaf", "leave:ancestor",}
        return equalEvents(events, expected)
    }

    private func hoverFocusLossOrder() bool {
        let events = List[string]()
        let driver = InputFixtureDriver(InputPointerHoverLifecycleCell{Events: events}, 200, 100)
        driver.Move(25.0F, 25.0F)
        driver.FocusLost()
        return equalEvents(
            events,
            []string{"enter:root", "enter:ancestor", "enter:leaf", "leave:leaf", "leave:ancestor", "leave:root",}
        )
    }

    private func hoverTransformOrder() bool {
        let events = List[PointerEvent]()
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 20,
                Height: 20,
                Transform: Transform{TranslateX: 40},
                TransformOriginX: Length.Percent(0),
                TransformOriginY: Length.Percent(0),
                OnPointerEnter: (e PointerEvent) -> {
                    events.Add(e)
                },
                OnPointerLeave: (e PointerEvent) -> {
                    events.Add(e)
                },
            }
        )
        Layout().Calculate(root, 100.0F, 100.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.QueuePointerMove(45.0F, 5.0F)
        input.Drain(root, resolver, 0.0, nil)
        input.QueuePointerMove(75.0F, 5.0F)
        input.Drain(root, resolver, 0.0, nil)
        return events.Count == 2 && Math.Abs(events[0].Position.X - 5.0) < 0.001
        && Math.Abs(events[1].Position.X - 35.0) < 0.001
    }

    private func equalEvents(actual List[string], expected[]string) bool {
        if actual.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if actual[i] != expected[i] {
                return false
            }
        }
        return true
    }

    private func pointerState(
        event PointerEvent,
        id int64,
        device PointerDevice,
        primary bool,
        expectedPressure float64
    ) bool -> event.PointerId == id &&
        event.Device == device &&
        event.IsPrimary == primary
    && Math.Abs(event.Pressure - expectedPressure) < 0.001

    @Fact
    public func PointerAndKeyboardPressesShareStateSafely() -> UiTestThread.Check(
        check_PointerAndKeyboardPressesShareStateSafely
    )

    private func check_PointerAndKeyboardPressesShareStateSafely() bool {
        let driver = InputFixtureDriver(SizedRootFixture(() -> Button{Width: 100.0, Height: 50.0}), 100, 50)
        guard let tree = driver.Window.Tree else {
            return false
        }
        if !driver.Input.FocusElement(driver.Resolver, tree) {
            return false
        }
        driver.Input.QueuePointerPress(25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueueKeyPress(Key.Space, KeyModifiers{})
        driver.Input.QueueKeyRelease(Key.Space)
        driver.Drain()
        if !tree.Pressed || tree.PointerPressCount != 1 || tree.KeyboardPressed {
            return false
        }
        driver.Input.QueuePointerRelease(25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Drain()
        if tree.Pressed || tree.PointerPressCount != 0 || tree.KeyboardPressed {
            return false
        }

        driver.Input.QueuePointerPress(25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueueKeyPress(Key.Space, KeyModifiers{})
        driver.Drain()
        if !tree.Pressed || tree.PointerPressCount != 1 || !tree.KeyboardPressed {
            return false
        }
        driver.Input.QueuePointerRelease(25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Drain()
        if !tree.Pressed || tree.PointerPressCount != 0 || !tree.KeyboardPressed {
            return false
        }
        driver.Input.QueueKeyRelease(Key.Space)
        driver.Drain()
        return !tree.Pressed && tree.PointerPressCount == 0 && !tree.KeyboardPressed
    }

    private func containsPointerEvent(events List[string], prefix string) bool {
        for i in 0 ... events.Count {
            if events[i].StartsWith(prefix) {
                return true
            }
        }
        return false
    }

    @Fact
    public func PointerCancelBalancesAnActiveRouteOnFocusLossAndInvalidation() -> UiTestThread.Check(
        check_PointerCancelBalancesAnActiveRouteOnFocusLossAndInvalidation
    )

    private func check_PointerCancelBalancesAnActiveRouteOnFocusLossAndInvalidation() bool -> cancelAfterFocusLoss()
    && cancelAfterInvalidation(1)
    && cancelAfterInvalidation(2)
    && cancelAfterInvalidation(3)
    && cancelAfterInvalidation(4)
    && cancelAfterInvalidation(5)
    && completedPointerRouteDoesNotCancel()
    && throwingCancelStillCleansUp()
    && throwingUpStillCleansUp()

    private func cancelAfterFocusLoss() bool {
        let events = List[string]()
        let cell = InputPointerCancelCell{Events: events}
        let driver = InputFixtureDriver(cell, 100, 100)
        let modifiers = (KeyModifiers.Alt | KeyModifiers.Shift | KeyModifiers.Ctrl | KeyModifiers.Super)
        driver.Move(25.0F, 25.0F)
        driver.Input.QueuePointerPress(25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.FocusLost()
        driver.Drain()
        return cancelledPointerRouteIsBalanced(cell, driver, events)
    }

    private func cancelAfterInvalidation(cause int32) bool {
        let events = List[string]()
        let cell = InputPointerCancelCell{Events: events}
        let driver = InputFixtureDriver(cell, 100, 100)
        let modifiers = (KeyModifiers.Alt | KeyModifiers.Shift | KeyModifiers.Ctrl | KeyModifiers.Super)
        driver.Input.QueuePointerPress(25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.Drain()
        cell.Cause = cause
        cell.RequestRebuild()
        driver.Update()
        return cancelledPointerRouteIsBalanced(cell, driver, events)
    }

    private func cancelledPointerRouteIsBalanced(
        cell InputPointerCancelCell,
        driver InputFixtureDriver,
        events List[string]
    ) bool {
        let expected = cell.Cause == 1 ? []string{
            "down:child:1:1:15:15:25:25:0:0:1111",
            "down:root:1:1:25:25:25:25:0:0:1111",
            "cancel:root:0:0:25:25:25:25:0:0:1111",
        } : []string{
            "down:child:1:1:15:15:25:25:0:0:1111",
            "down:root:1:1:25:25:25:25:0:0:1111",
            "cancel:child:0:0:15:15:25:25:0:0:1111",
            "cancel:root:0:0:25:25:25:25:0:0:1111",
        }
        if events.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        if cell.Cause != 1 {
            guard let tree = driver.Window.Tree else {
                return false
            }
            if tree.Children[0].Hovered || tree.Children[0].Pressed {
                return false
            }
        }
        driver.PointerUp(25.0F, 25.0F, PointerButton.Primary)
        driver.Drain()
        driver.Update()
        return events.Count == expected.Length && cell.Clicks == 0
    }

    private func completedPointerRouteDoesNotCancel() bool {
        let events = List[string]()
        let cell = InputPointerCancelCell{Events: events}
        let driver = InputFixtureDriver(cell, 100, 100)
        let modifiers = (KeyModifiers.Alt | KeyModifiers.Shift | KeyModifiers.Ctrl | KeyModifiers.Super)
        driver.Input.QueuePointerPress(25.0F, 25.0F, PointerButton.Primary, modifiers)
        driver.PointerUp(25.0F, 25.0F, PointerButton.Primary)
        driver.Drain()
        let expected = []string{
            "down:child:1:1:15:15:25:25:0:0:1111",
            "down:root:1:1:25:25:25:25:0:0:1111",
            "up:child:1:0:15:15:25:25:0:0:0000",
            "up:root:1:0:25:25:25:25:0:0:0000",
        }
        if events.Count != expected.Length || cell.Clicks != 1 {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        cell.Cause = 3
        cell.RequestRebuild()
        driver.Update()
        cell.Cause = 1
        cell.RequestRebuild()
        driver.Update()
        return events.Count == expected.Length && cell.Clicks == 1
    }

    private func throwingCancelStillCleansUp() bool {
        let events = List[string]()
        let cell = InputPointerCancelCell{Events: events, ThrowOnCancel: true}
        let driver = InputFixtureDriver(cell, 100, 100)
        driver.PointerDown(25.0F, 25.0F, PointerButton.Primary)
        driver.Drain()
        cell.Cause = 1
        cell.RequestRebuild()
        var threw = false
        try {
            driver.Update()
        } catch (e Exception) {
            threw = true
        }
        if !threw || events.Count != 3 {
            return false
        }
        driver.PointerUp(25.0F, 25.0F, PointerButton.Primary)
        driver.Drain()
        driver.Update()
        return events.Count == 3 && cell.Clicks == 0
    }

    private func throwingUpStillCleansUp() bool {
        let events = List[string]()
        let cell = InputPointerCancelCell{Events: events, ThrowOnUp: true}
        let driver = InputFixtureDriver(cell, 100, 100)
        driver.PointerDown(25.0F, 25.0F, PointerButton.Primary)
        driver.Drain()
        driver.PointerUp(25.0F, 25.0F, PointerButton.Primary)
        var threw = false
        try {
            driver.Drain()
        } catch (e Exception) {
            threw = true
        }
        if !threw || events.Count != 3 {
            return false
        }
        cell.Cause = 1
        cell.RequestRebuild()
        driver.Update()
        try {
            driver.Drain()
        } catch (e Exception) {
            return false
        }
        return events.Count == 3 && cell.Clicks == 0
    }

    @Fact
    public func PointerHoverActiveAndSiblingIsolation() -> UiTestThread.Check(
        check_PointerHoverActiveAndSiblingIsolation
    )

    private func check_PointerHoverActiveAndSiblingIsolation() bool {
        let chain = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 200.0,
                    .Height: 200.0,
                    .HoverStyle: Style{Opacity: 0.5},
                    Container{Width: 50.0, Height: 50.0, HoverStyle: Style{Opacity: 0.25}},
                }
            ),
            200,
            200
        )
        chain.Move(25.0F, 25.0F)
        guard let root = chain.Window.Tree else {
            return false
        }
        let inner = root.Children[0]
        if !root.Hovered || !inner.Hovered || root.Opacity != 0.5 || inner.Opacity != 0.25 {
            return false
        }
        chain.Press(25.0F, 25.0F)
        if !root.Pressed || !inner.Pressed {
            return false
        }
        chain.Release(25.0F, 25.0F)
        if root.Pressed || inner.Pressed {
            return false
        }
        chain.Move(150.0F, 150.0F)
        if !root.Hovered || inner.Hovered || inner.Opacity != 1.0 {
            return false
        }

        let siblings = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 200.0,
                    .Height: 200.0,
                    .FlexDirection: FlexDirection.Row,
                    Container{Width: 50.0, Height: 50.0, HoverStyle: Style{Opacity: 0.5}},
                    Container{Width: 50.0, Height: 50.0, HoverStyle: Style{Opacity: 0.5}},
                }
            ),
            200,
            200
        )
        siblings.Move(25.0F, 25.0F)
        guard let cards = siblings.Window.Tree else {
            return false
        }
        return cards.Children[0].Opacity == 0.5 && cards.Children[1].Opacity == 1.0
    }

    @Fact
    public func PointerReacquiresHoverAfterRebuild() -> UiTestThread.Check(check_PointerReacquiresHoverAfterRebuild)

    private func check_PointerReacquiresHoverAfterRebuild() bool {
        let cell = InputHoverReplacementCell{}
        let driver = InputFixtureDriver(cell, 200, 200)
        driver.Move(25.0F, 25.0F)
        guard let before = driver.Window.Tree else {
            return false
        }
        let old = before.Children[0]
        cell.Increment()
        driver.Update()
        guard let after = driver.Window.Tree else {
            return false
        }
        let current = after.Children[0]
        return current != old && current.Hovered && current.Opacity == 0.5
    }

    @Fact
    public func PointerEventsFlushStyleChangesInOrder() -> UiTestThread.Check(
        check_PointerEventsFlushStyleChangesInOrder
    )

    private func check_PointerEventsFlushStyleChangesInOrder() bool {
        let cell = InputHoverHidesCell{}
        let driver = InputFixtureDriver(cell, 200, 200)
        driver.Input.QueuePointerMove(25.0F, 25.0F)
        driver.Input.QueuePointerPress(25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueuePointerRelease(25.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Drain()
        return cell.Clicks == 0
    }

    @Fact
    public func FocusStyleFollowsKeyboardModalityAndKeepsTextInputVisible() -> UiTestThread.Check(
        check_FocusStyleFollowsKeyboardModalityAndKeepsTextInputVisible
    )

    private func check_FocusStyleFollowsKeyboardModalityAndKeepsTextInputVisible() bool {
        let resolver = Resolver{}
        let input = InputCoordinator()
        using let controller = TextEditorController(TextDocument(""))
        let root = Reconciler{Res: resolver}.Mount(
            Container(){
                .Width: 200,
                .Height: 40,
                .FlexDirection: FlexDirection.Row,
                Button{Width: 50, Height: 40, FocusStyle: Style{Opacity: 0.5}},
                Button{Width: 50, Height: 40, FocusStyle: Style{Opacity: 0.5}},
                TextEntry{Width: 50, Height: 40, FocusStyle: Style{Opacity: 0.5}},
                TextEditor(){Controller = controller, Width = 50, Height = 40, FocusStyle = Style{Opacity: 0.5}},
            }
        )
        Layout().Calculate(root, 200.0F, 40.0F)
        input.QueuePointerPress(25.0F, 20.0F)
        input.QueuePointerRelease(25.0F, 20.0F)
        input.Drain(root, resolver, 0.0, nil)
        let first = root.Children[0]
        let second = root.Children[1]
        if !first.Focused || first.FocusVisible || first.Opacity != 1.0 {
            return false
        }
        input.QueueKeyPress(Key.Tab, KeyModifiers{})
        input.QueueKeyRelease(Key.Tab)
        input.Drain(root, resolver, 0.0, nil)
        if first.FocusVisible || !second.Focused || !second.FocusVisible || second.Opacity != 0.5 {
            return false
        }
        input.QueuePointerPress(75.0F, 20.0F)
        input.QueuePointerRelease(75.0F, 20.0F)
        input.Drain(root, resolver, 0.0, nil)
        if !second.Focused || second.FocusVisible || second.Opacity != 1.0 {
            return false
        }
        for key in[]Key{Key.Tab, Key.Left, Key.Right, Key.Up, Key.Down, Key.Home, Key.End, Key.PageUp, Key.PageDown} {
            input.QueueKeyPress(key, KeyModifiers.Shift)
            input.QueueKeyRelease(key)
            input.Drain(root, resolver, 0.0, nil)
            input.FocusElement(resolver, second)
            resolver.Flush()
            if !second.FocusVisible || second.Opacity != 0.5 {
                return false
            }
            input.QueuePointerPress(75.0F, 20.0F, PointerButton.Secondary, KeyModifiers{})
            input.QueuePointerRelease(75.0F, 20.0F, PointerButton.Secondary, KeyModifiers{})
            input.Drain(root, resolver, 0.0, nil)
            if !second.Focused || second.FocusVisible || second.Opacity != 1.0 {
                return false
            }
        }
        for i in 2 ... 4 {
            let x = float32(i * 50 + 25)
            input.QueuePointerPress(x, 20.0F)
            input.QueuePointerRelease(x, 20.0F)
            input.Drain(root, resolver, 0.0, nil)
            if !root.Children[i].Focused || !root.Children[i].FocusVisible
            || root.Children[i].Opacity != 0.5 {
                return false
            }
        }
        input.Dispose()
        return !root.Children[3].Focused && !root.Children[3].FocusVisible
    }

    @Fact
    public func KeyboardTraversalRevealsNestedScrollAncestors() -> UiTestThread.Check(
        check_KeyboardTraversalRevealsNestedScrollAncestors
    )

    private func check_KeyboardTraversalRevealsNestedScrollAncestors() bool {
        let driver = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 100,
                    .Height: 100,
                    .OverflowY: Overflow.Scroll,
                    Container{Height: 150, FlexShrink: 0},
                    Container(){
                        .Width: 100,
                        .Height: 100,
                        .FlexShrink: 0,
                        .OverflowY: Overflow.Scroll,
                        Button{Width: 80, Height: 30, FlexShrink: 0},
                        Container{Height: 150, FlexShrink: 0},
                        Button{Width: 80, Height: 30, FlexShrink: 0},
                    },
                }
            ),
            100,
            100
        )
        guard let outer = driver.Window.Tree else {
            return false
        }
        let inner = outer.Children[1]
        let last = inner.Children[2]
        driver.Key(Key.Tab, false, false)
        driver.Step(1.0)
        driver.Key(Key.Tab, false, false)
        driver.Step(1.0)
        if !last.Focused || outer.ScrollY <= 0.0F || inner.ScrollY <= 0.0F {
            return false
        }
        let lastBounds = TransformGeometry.BoundsToWindow(last)
        let innerBounds = TransformGeometry.BoundsToWindow(inner)
        let outerBounds = TransformGeometry.BoundsToWindow(outer)
        if lastBounds.Y < innerBounds.Y || lastBounds.Y + lastBounds.H > innerBounds.Y + innerBounds.H
        || lastBounds.Y < outerBounds.Y || lastBounds.Y + lastBounds.H > outerBounds.Y + outerBounds.H {
            return false
        }
        driver.Key(Key.Tab, true, false)
        driver.Step(1.0)
        return inner.Children[0].Focused && inner.ScrollY == 0.0F
    }

    @Fact
    public func FocusTransferAndTraversal() -> UiTestThread.Check(check_FocusTransferAndTraversal)

    private func check_FocusTransferAndTraversal() bool {
        let clear = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 200.0,
                    .Height: 200.0,
                    Container{Width: 50.0, Height: 50.0, Focusable: true, FocusStyle: Style{Opacity: 0.5}},
                }
            ),
            200,
            200
        )
        clear.Press(25.0F, 25.0F)
        guard let clearRoot = clear.Window.Tree else {
            return false
        }
        if !clearRoot.Children[0].Focused || clearRoot.Children[0].Opacity != 1.0 {
            return false
        }
        clear.Press(150.0F, 150.0F)
        if clearRoot.Children[0].Focused || clearRoot.Children[0].Opacity != 1.0 {
            return false
        }

        let transfer = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 200.0,
                    .Height: 200.0,
                    .FlexDirection: FlexDirection.Row,
                    Container{Width: 50.0, Height: 50.0, Focusable: true},
                    Container{Width: 50.0, Height: 50.0, Focusable: true},
                }
            ),
            200,
            200
        )
        transfer.Press(25.0F, 25.0F)
        transfer.Press(75.0F, 25.0F)
        guard let transferRoot = transfer.Window.Tree else {
            return false
        }
        if transferRoot.Children[0].Focused || !transferRoot.Children[1].Focused {
            return false
        }

        let traversal = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 300.0,
                    .Height: 200.0,
                    TextEntry{Key: "a", Width: 100.0, Height: 30.0},
                    Container{Key: "b", Width: 100.0, Height: 30.0, Focusable: true},
                    TextEntry{Key: "c", Width: 100.0, Height: 30.0},
                }
            ),
            300,
            200
        )
        traversal.Key(Key.Tab, false, false)
        if focusedKey(traversal.Window.Tree) != "a" {
            return false
        }
        traversal.Char("z")
        traversal.Key(Key.Tab, false, false)
        if focusedKey(traversal.Window.Tree) != "b" {
            return false
        }
        traversal.Key(Key.Tab, false, false)
        traversal.Key(Key.Tab, false, false)
        if focusedKey(traversal.Window.Tree) != "a" {
            return false
        }
        traversal.Key(Key.Tab, true, false)
        guard let traversalRoot = traversal.Window.Tree else {
            return false
        }
        if focusedKey(traversal.Window.Tree) != "c" || traversalRoot.Children[0].Buffer != "z" {
            return false
        }

        let disabled = InputDisabledCell{}
        let disabledDriver = InputFixtureDriver(disabled, 400, 100)
        guard let disabledRoot = disabledDriver.Window.Tree else {
            return false
        }
        guard let button = findByKey(disabledRoot, "button") else {
            return false
        }
        guard let disabledEntry = findByKey(disabledRoot, "entry") else {
            return false
        }
        if !button.Disabled || button.Focusable || button.Opacity != 0.5
        || !disabledEntry.Disabled || disabledEntry.Focusable {
            return false
        }

        disabledDriver.Move(25.0F, 15.0F)
        disabledDriver.Press(25.0F, 15.0F)
        disabledDriver.Release(25.0F, 15.0F)
        if button.Hovered || button.Pressed || button.Focused || disabled.ButtonClicks != 0 {
            return false
        }

        disabledDriver.Press(125.0F, 15.0F)
        disabledDriver.Release(125.0F, 15.0F)
        disabledDriver.Char("x")
        if disabledEntry.Focused || disabledEntry.Buffer != "" {
            return false
        }

        disabledDriver.Press(225.0F, 15.0F)
        disabledDriver.Release(225.0F, 15.0F)
        if disabled.GroupClicks != 0 {
            return false
        }

        disabledDriver.Key(Key.Tab, false, false)
        if focusedKey(disabledDriver.Window.Tree) != "enabled" {
            return false
        }
        disabledDriver.Key(Key.Enter, false, false)
        if disabled.EnabledClicks != 1 {
            return false
        }
        disabledDriver.Input.QueueKeyRelease(Key.Enter)
        disabledDriver.Drain()

        let dynamicCell = InputDisableFocusedEntryCell{}
        let dynamic = InputFixtureDriver(dynamicCell, 200, 50)
        dynamic.Press(10.0F, 10.0F)
        guard let before = dynamic.Window.Tree else {
            return false
        }
        if !before.Focused || !before.Pressed {
            return false
        }
        dynamicCell.Disable()
        dynamic.Update()
        guard let after = dynamic.Window.Tree else {
            return false
        }
        let caret = after.Caret
        dynamic.Move(190.0F, 10.0F)
        dynamic.Release(190.0F, 10.0F)
        dynamic.Char("x")
        return after.Disabled && !after.Focused && !after.Pressed
        && after.Buffer == "hello" && after.Caret == caret
    }

    @Fact
    public func AutoFocusSelectsFirstEligibleNodeOnlyWhenFocusIsEmpty() -> UiTestThread.Check(
        check_AutoFocusSelectsFirstEligibleNodeOnlyWhenFocusIsEmpty
    )

    private func check_AutoFocusSelectsFirstEligibleNodeOnlyWhenFocusIsEmpty() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        try {
            let driver = InputFixtureDriver(
                SizedRootFixture(
                    () -> Container(){
                        .Width: 200.0,
                        .Height: 160.0,
                        Container(){
                            .Key: "hidden-root",
                            .Visibility: Visibility.Hidden,
                            TextEntry{Key: "hidden", AutoFocus: true, Height: 30.0}
                        },
                        Container(){
                            .Key: "disabled-root",
                            .Disabled: true,
                            TextEntry{Key: "disabled", AutoFocus: true, Height: 30.0}
                        },
                        TextEntry{Key: "first", AutoFocus: true, Height: 30.0},
                        TextEntry{Key: "second", Height: 30.0},
                    }
                ),
                200,
                160
            )
            if focusedKey(driver.Window.Tree) != "first" {
                return false
            }
            driver.Key(Key.Tab, false, false)
            if focusedKey(driver.Window.Tree) != "second" {
                return false
            }
            driver.Update()
            if focusedKey(driver.Window.Tree) != "second" {
                return false
            }
            driver.FocusLost()
            driver.Update()
            if focusedKey(driver.Window.Tree) != "" {
                return false
            }
            driver.Input.FocusGained()
            driver.Update()
            return focusedKey(driver.Window.Tree) == "first"
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func InactiveWindowCaretNeitherDrawsNorWakesAndReturnsOnActivation() -> UiTestThread.Check(
        check_InactiveWindowCaretNeitherDrawsNorWakesAndReturnsOnActivation
    )

    private func check_InactiveWindowCaretNeitherDrawsNorWakesAndReturnsOnActivation() bool {
        let savedMac = InputPolicy.Mac
        try {
            for mac in[]bool{false, true} {
                InputPolicy.Mac = mac
                let cell = InputRestoreFocusCell{}
                let driver = InputFixtureDriver(cell, 200, 140)
                driver.Key(Key.Tab, false, false)
                driver.Key(Key.Left, false, false)
                guard let second = findByKey(driver.Window.Tree!!, "second") else {
                    return false
                }
                if !second.Focused || second.Caret != 4 || driver.Input.NextTickDeadlineSeconds() > 0.51 {
                    return false
                }
                driver.Step(0.6)
                driver.FocusLost()
                driver.Update()
                if focusedKey(driver.Window.Tree) != ""
                || !Double.IsPositiveInfinity(driver.Input.NextTickDeadlineSeconds()) {
                    return false
                }
                let blink = second.BlinkT
                driver.Step(0.6)
                if second.BlinkT != blink {
                    return false
                }
                driver.Input.FocusGained()
                driver.Update()
                if driver.Input.NextTickDeadlineSeconds() > 0.5 {
                    return false
                }
                if mac {
                    if !second.Focused || second.Caret != 4 || second.Anchor != 4 || second.BlinkT != 0.0 {
                        return false
                    }
                } else if focusedKey(driver.Window.Tree) != "first" {
                    return false
                }
            }

            InputPolicy.Mac = true
            let scopedCell = InputRestoreFocusCell{}
            let scopedDriver = InputFixtureDriver(scopedCell, 200, 140)
            scopedDriver.Key(Key.Tab, false, false)
            if focusedKey(scopedDriver.Window.Tree) != "second" {
                return false
            }
            scopedDriver.FocusLost()
            scopedDriver.Update()
            using let activeScope = scopedCell.ScopeHandle.FocusScope(FocusScopeOptions{Modal: true})
            scopedDriver.Input.FocusGained()
            scopedDriver.Update()
            return scopedDriver.Input.FocusedNode()?.Key == "scoped"
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func UnfocusedPointerHoverPreservesKeyboardAndPressFocusGate() -> UiTestThread.Check(
        check_UnfocusedPointerHoverPreservesKeyboardAndPressFocusGate
    )

    private func check_UnfocusedPointerHoverPreservesKeyboardAndPressFocusGate() bool {
        var keyEvents int32
        var clicks int32
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(
            Button{
                Width: 100,
                Height: 50,
                HoverStyle: Style{Opacity: 0.5},
                OnKeyDown: (e KeyEvent) -> {
                    keyEvents++
                    return false
                },
                OnClick: () -> {
                    clicks++
                },
            }
        )
        Layout().Calculate(root, 100.0F, 50.0F)
        let input = InputCoordinator()
        let onKeyPress = (key Key, modifiers KeyModifiers) -> {
            keyEvents++
        }
        input.FocusLost(root, resolver)
        input.QueuePointerMove(25.0F, 25.0F)
        input.Drain(root, resolver, 0.0, onKeyPress)
        if !root.Hovered {
            return false
        }
        input.QueueKeyPress(Key.Tab, KeyModifiers{})
        input.QueueKeyRelease(Key.Tab)
        input.Drain(root, resolver, 0.0, onKeyPress)
        if keyEvents != 0 || root.Focused {
            return false
        }
        input.QueuePointerPress(25.0F, 25.0F)
        input.QueuePointerRelease(25.0F, 25.0F)
        input.Drain(root, resolver, 0.0, onKeyPress)
        if root.Focused || root.Pressed || clicks != 0 || input.FocusedNode() != nil {
            return false
        }
        input.QueuePointerMove(25.0F, 25.0F)
        input.FocusGained()
        input.QueuePointerPress(25.0F, 25.0F)
        input.Drain(root, resolver, 0.0, onKeyPress)
        if !root.Focused || !root.Pressed || input.FocusedNode() != root {
            return false
        }
        input.QueuePointerRelease(25.0F, 25.0F)
        input.Drain(root, resolver, 0.0, onKeyPress)
        return root.Focused && !root.Pressed && clicks == 1 && keyEvents == 0
    }

    @Fact
    public func FocusReplacementDropsStaleFocus() -> UiTestThread.Check(check_FocusReplacementDropsStaleFocus)

    private func check_FocusReplacementDropsStaleFocus() bool {
        let cell = InputFocusReplacementCell{}
        let driver = InputFixtureDriver(cell, 200, 200)
        driver.Press(25.0F, 25.0F)
        guard let before = driver.Window.Tree else {
            return false
        }
        if !before.Children[0].Focused {
            return false
        }
        cell.Increment()
        driver.Update()
        guard let after = driver.Window.Tree else {
            return false
        }
        if after.Children[0].Focused {
            return false
        }
        driver.Press(150.0F, 150.0F)
        driver.Press(25.0F, 25.0F)
        return if !after.Children[0].Focused {
            false
        } else {
            focusLossClearsInputState()
        }
    }

    @Fact
    public func EditHandlesGraphemeClustersAndWordBoundaries() -> UiTestThread.Check(
        check_EditHandlesGraphemeClustersAndWordBoundaries
    )

    private func check_EditHandlesGraphemeClustersAndWordBoundaries() bool {
        let surrogate = Edit.Backspace(EditState{Text: "A\uD83D\uDE00", Caret: 3, Anchor: 3})
        if surrogate.Text != "A" || surrogate.Caret != 1 || surrogate.Anchor != 1 {
            return false
        }
        let combining = Edit.Delete(EditState{Text: "e\u0301x", Caret: 0, Anchor: 0})
        if combining.Text != "x" || combining.Caret != 0 || combining.Anchor != 0 {
            return false
        }
        let familyText = "A\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67\u200D\uD83D\uDC66B"
        let family = Edit.Delete(EditState{Text: familyText, Caret: 1, Anchor: 1})
        if family.Text != "AB" || family.Caret != 1 || family.Anchor != 1 {
            return false
        }
        let words = EditState{
            Text: "e\u0301\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67\u200D\uD83D\uDC66x",
            Caret: 0,
            Anchor: 0
        }
        if Edit.WordRight(words, false).Caret != 2
        || Edit.WordRight(EditState{Text: words.Text, Caret: 2, Anchor: 2}, false).Caret != 14
        || Edit.WordLeft(EditState{Text: words.Text, Caret: 14, Anchor: 14}, false).Caret != 13
        || Edit.WordLeft(EditState{Text: words.Text, Caret: 13, Anchor: 13}, false).Caret != 0 {
            return false
        }
        let killRight = Edit.KillWordRight(EditState{Text: words.Text, Caret: 2, Anchor: 2})
        if killRight.Text != "e\u0301" || killRight.Caret != 2 || killRight.Anchor != 2 {
            return false
        }
        let killLeft = Edit.KillWordLeft(EditState{Text: words.Text, Caret: 14, Anchor: 14})
        if killLeft.Text != "e\u0301\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67\u200D\uD83D\uDC66" ||
            killLeft.Caret != 13 ||
            killLeft.Anchor != 13 {
            return false
        }
        let killLeftGap = Edit.KillWordLeft(EditState{Text: words.Text, Caret: 13, Anchor: 13})
        if killLeftGap.Text != "x" || killLeftGap.Caret != 0 || killLeftGap.Anchor != 0 {
            return false
        }
        let selected = Edit.SelectWordAt(EditState{Text: "e\u0301x", Caret: 0, Anchor: 0}, 1)
        return selected.Caret == 3 && selected.Anchor == 0 && Edit.Selected(selected) == "e\u0301x"
    }

    @Fact
    public func TextEntryUndoRestoresSelectionAndGroupsTyping() -> UiTestThread.Check(
        check_TextEntryUndoRestoresSelectionAndGroupsTyping
    )

    private func check_TextEntryUndoRestoresSelectionAndGroupsTyping() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        try {
            let cell = InputEntryCell{value: "abc", writeBack: true}
            let driver = entryDriver(cell)
            let input = driver.Window.Input
            if !input.SetSelection(3, 1) {
                return false
            }
            driver.Char("x")
            driver.Update()
            driver.Char("y")
            driver.Update()
            driver.Key(Key.Left, false, false)
            driver.Key(Key.Z, false, true)
            if cell.value != "abc" || cell.changed != "abc"
            || entry(driver).Anchor != 3 || entry(driver).Caret != 1 {
                return false
            }
            driver.Key(Key.Z, true, true)
            if cell.value != "axy" || entry(driver).Anchor != 3
            || entry(driver).Caret != 3 {
                return false
            }
            driver.Key(Key.Z, false, true)
            driver.Char("q")
            if cell.value != "aq" || input.Execute(TextCommand{Kind: TextCommandKind.Redo}) {
                return false
            }
            driver.Key(Key.Left, false, false)
            driver.Key(Key.Right, false, false)
            driver.Char("r")
            driver.Key(Key.Z, false, true)
            return cell.value == "aq" && entry(driver).Caret == 2
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func TextEntryUndoSeparatesClipboardAndWordDeletion() -> UiTestThread.Check(
        check_TextEntryUndoSeparatesClipboardAndWordDeletion
    )

    private func check_TextEntryUndoSeparatesClipboardAndWordDeletion() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        try {
            let cell = InputEntryCell{writeBack: true}
            let driver = entryDriver(cell)
            for value in[]string{"a", "b", " ", "c", "d"} {
                driver.Char(value)
            }
            driver.Key(Key.Backspace, false, true)
            driver.Key(Key.Backspace, false, true)
            driver.Key(Key.Z, false, true)
            if cell.value != "ab " || entry(driver).Caret != 3 {
                return false
            }
            driver.Key(Key.Z, false, true)
            if cell.value != "ab cd" || entry(driver).Caret != 5 {
                return false
            }
            driver.Key(Key.A, false, true)
            driver.Key(Key.X, false, true)
            driver.Key(Key.V, false, true)
            driver.Key(Key.Z, false, true)
            if cell.value != "" || entry(driver).Caret != 0 {
                return false
            }
            driver.Key(Key.Z, false, true)
            if cell.value != "ab cd" || entry(driver).Anchor != 0
            || entry(driver).Caret != 5 {
                return false
            }
            driver.Key(Key.Y, false, true)
            return cell.value == "" && entry(driver).Caret == 0
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func TextEntryUndoResetsExternalControlledValues() -> UiTestThread.Check(
        check_TextEntryUndoResetsExternalControlledValues
    )

    private func check_TextEntryUndoResetsExternalControlledValues() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        try {
            let cell = InputEntryCell{writeBack: true, controlled: true}
            let driver = entryDriver(cell)
            driver.Char("a")
            driver.Update()
            driver.Char("b")
            driver.Update()
            driver.Key(Key.Z, false, true)
            if cell.value != "" {
                return false
            }
            driver.Key(Key.Y, false, true)
            if cell.value != "ab" {
                return false
            }
            cell.value = "external"
            cell.RequestRebuild()
            driver.Update()
            let input = driver.Window.Input
            if input.Execute(TextCommand{Kind: TextCommandKind.Undo})
            || input.Execute(TextCommand{Kind: TextCommandKind.Redo})
            || entry(driver).Buffer != "external" || cell.changed != "ab" {
                return false
            }
            driver.Char("c")
            driver.Update()
            driver.Key(Key.Z, false, true)
            return cell.value == "external" && entry(driver).Caret == 2
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func ReadOnlyEntryPreservesTextAndAllowsSelection() -> UiTestThread.Check(
        check_ReadOnlyEntryPreservesTextAndAllowsSelection
    )

    private func check_ReadOnlyEntryPreservesTextAndAllowsSelection() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        let cell = InputEntryCell{value: "seed"}
        let driver = InputFixtureDriver(cell, 300, 100)
        if Environment.GetEnvironmentVariable("GOO_READ_ONLY_NATIVE_CLIPBOARD") == "1" {
            driver.Window.Open()
        }
        try {
            driver.Press(10.0F, 10.0F)
            driver.Release(10.0F, 10.0F)
            driver.Key(Key.End, false, true)
            driver.Char("x")
            driver.Key(Key.End, false, true)
            driver.Char("y")
            driver.Key(Key.Z, false, true)
            driver.Input.QueueComposition("pending", 0, 3)
            driver.Drain()
            cell.readOnly = true
            cell.RequestRebuild()
            driver.Update()
            let node = entry(driver)
            if driver.Input.EditorSnapshot()?.IsReadOnly != true {
                return false
            }
            driver.Key(Key.A, false, true)
            driver.Key(Key.C, false, true)
            if node.Anchor != 0 || node.Caret != 5 {
                return false
            }
            driver.Char("changed")
            for key in[]Key{Key.Backspace, Key.Delete, Key.V, Key.X, Key.Z, Key.Y} {
                driver.Key(key, false, key != Key.Backspace && key != Key.Delete)
                if node.Buffer != "seedx" {
                    return false
                }
            }
            driver.Input.QueueComposition("composition", 0, 3)
            driver.Drain()
            if node.Buffer != "seedx" || driver.Input.EditorSnapshot()?.CompositionStart != -1 {
                return false
            }
            driver.Input.CommitEditorText(driver.Window.Tree, "committed")
            if node.Buffer != "seedx" {
                return false
            }
            driver.Press(10.0F, 10.0F)
            driver.Move(50.0F, 10.0F)
            driver.Release(50.0F, 10.0F)
            if node.Anchor == node.Caret || node.Buffer != "seedx" {
                return false
            }
            driver.Key(Key.Home, false, true)
            if node.Caret != 0 {
                return false
            }
            driver.Key(Key.End, true, true)
            if node.Anchor != 0 || node.Caret != 5 {
                return false
            }
            cell.readOnly = false
            cell.RequestRebuild()
            driver.Update()
            driver.Key(Key.End, false, true)
            driver.Key(Key.V, false, true)
            return node.Buffer == "seedxseedx"
        } finally {
            InputPolicy.Mac = savedMac
            driver.Window.Close()
        }
    }

    @Fact
    public func TextEntryCommandsAndSanitization() -> UiTestThread.Check(check_TextEntryCommandsAndSanitization)

    private func check_TextEntryCommandsAndSanitization() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        try {
            let typed = InputEntryCell{}
            let typing = entryDriver(typed)
            typing.Char("h")
            typing.Char("i")
            if entry(typing).Buffer != "hi" || typed.changed != "hi" {
                return false
            }
            typing.Key(Key.Left, true, false)
            typing.Key(Key.Left, true, false)
            typing.Char("Z")
            if entry(typing).Buffer != "Z" {
                return false
            }

            let replace = InputEntryCell{}
            let replacing = entryDriver(replace)
            replacing.Char("a")
            replacing.Char("b")
            replacing.Char("c")
            replacing.Key(Key.A, false, true)
            replacing.Char("Z")
            if entry(replacing).Buffer != "Z" {
                return false
            }

            let words = InputEntryCell{}
            let wordDriver = entryDriver(words)
            for value in[]string{"a", "b", " ", "c", "d"} {
                wordDriver.Char(value)
            }
            wordDriver.Key(Key.Backspace, false, true)
            if entry(wordDriver).Buffer != "ab " {
                return false
            }

            let edges = InputEntryCell{value: "ab"}
            let edgeDriver = entryDriver(edges)
            edgeDriver.Key(Key.Home, false, false)
            edgeDriver.Key(Key.Backspace, false, false)
            edgeDriver.Key(Key.End, false, false)
            edgeDriver.Key(Key.Delete, false, false)
            if entry(edgeDriver).Buffer != "ab" {
                return false
            }
            edgeDriver.Key(Key.Home, false, false)
            edgeDriver.Key(Key.Right, false, false)
            edgeDriver.Key(Key.Delete, false, false)
            if entry(edgeDriver).Buffer != "a" {
                return false
            }

            let right = InputEntryCell{value: "foo  bar-baz"}
            let rightDriver = entryDriver(right)
            rightDriver.Key(Key.Home, false, false)
            rightDriver.Key(Key.Right, false, true)
            if entry(rightDriver).Caret != 3 {
                return false
            }
            rightDriver.Key(Key.Delete, false, true)
            if entry(rightDriver).Buffer != "foo-baz" {
                return false
            }

            let sanitized = InputEntryCell{}
            let sanitizeDriver = entryDriver(sanitized)
            sanitizeDriver.Char("a\nb\tc")
            if entry(sanitizeDriver).Buffer != "a b c" {
                return false
            }

            let submit = InputEntryCell{}
            let submitDriver = entryDriver(submit)
            submitDriver.Char("a")
            submitDriver.Char("b")
            submitDriver.Key(Key.Enter, false, false)
            if submit.submitted != "ab" {
                return false
            }
            submitDriver.Key(Key.Escape, false, false)
            let submittedEntry = entry(submitDriver)
            if submittedEntry.Buffer != "" || submit.changed != "" || submittedEntry.Focused {
                return false
            }

            let copy = entryDriver(InputEntryCell{})
            copy.Char("h")
            copy.Char("i")
            copy.Key(Key.A, false, true)
            copy.Key(Key.C, false, true)
            copy.Key(Key.Right, false, false)
            copy.Key(Key.V, false, true)
            if entry(copy).Buffer != "hihi" {
                return false
            }

            let cut = entryDriver(InputEntryCell{})
            cut.Char("a")
            cut.Char("b")
            cut.Key(Key.A, false, true)
            cut.Key(Key.X, false, true)
            if entry(cut).Buffer != "" {
                return false
            }
            cut.Key(Key.V, false, true)
            if entry(cut).Buffer != "ab" {
                return false
            }

            let paste = entryDriver(InputEntryCell{})
            paste.Input.SetClipboardFallback("a\nb\tc")
            paste.Key(Key.V, false, true)
            if entry(paste).Buffer != "a b c" {
                return false
            }
            paste.Key(Key.A, false, true)
            paste.Input.SetClipboardFallback("1.5\n2")
            paste.Key(Key.V, false, true)
            return entry(paste).Buffer == "1.5 2"
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func KeyboardQueueAndRepeatLifecycle() -> UiTestThread.Check(check_KeyboardQueueAndRepeatLifecycle)

    private func check_KeyboardQueueAndRepeatLifecycle() bool {
        let preview = entryDriver(InputEntryCell{value: "aa"})
        preview.Key(Key.End, false, false)
        var consumed = true
        var previewCalls = 0
        var laterCalls = 0
        let handler Func[Key, KeyModifiers, bool] = (key Key, modifiers KeyModifiers) -> {
            previewCalls++
            return consumed
        }
        let later Func[Key, KeyModifiers, bool] = (key Key, modifiers KeyModifiers) -> {
            laterCalls++
            return false
        }
        preview.Window.Input.PreviewKeyPressed += handler
        preview.Window.Input.PreviewKeyPressed += later
        preview.Key(Key.Backspace, false, false)
        if previewCalls != 1 || laterCalls != 0 || entry(preview).Buffer != "aa" {
            return false
        }
        consumed = false
        preview.Key(Key.Backspace, false, false)
        if previewCalls != 2 || laterCalls != 1 || entry(preview).Buffer != "a" {
            return false
        }
        preview.Window.Input.PreviewKeyPressed -= handler
        preview.Window.Input.PreviewKeyPressed -= later
        preview.Key(Key.Backspace, false, false)
        if previewCalls != 2 || laterCalls != 1 || entry(preview).Buffer != "" {
            return false
        }

        let orderedCell = InputEntryCell{}
        let ordered = entryDriver(orderedCell)
        ordered.Input.QueueKeyPress(Key.A, KeyModifiers{})
        ordered.Input.QueueText("a")
        ordered.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        ordered.Drain()
        if entry(ordered).Buffer != "" {
            return false
        }

        let callbackCell = InputEntryCell{value: "aa"}
        let callback = entryDriver(callbackCell)
        callback.Key(Key.End, false, false)
        var calls = 0
        var secondCalls = 0
        let first Action[Key, KeyModifiers] = (key Key, modifiers KeyModifiers) -> {
            calls++
        }
        let second Action[Key, KeyModifiers] = (key Key, modifiers KeyModifiers) -> {
            secondCalls++
        }
        callback.Window.Input.KeyPressed += first
        callback.Window.Input.KeyPressed += second
        callback.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        callback.Drain()
        callback.Step(0.4)
        if calls != 1 || secondCalls != 1 || entry(callback).Buffer.Length != 0 {
            return false
        }
        callback.Window.Input.KeyPressed -= second
        callback.Input.QueueKeyPress(Key.A, KeyModifiers{})
        callback.Drain()
        if calls != 2 || secondCalls != 1 {
            return false
        }

        let releasedCell = InputEntryCell{value: "aa"}
        let released = entryDriver(releasedCell)
        released.Key(Key.End, false, false)
        released.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        released.Input.QueueKeyRelease(Key.Backspace)
        released.Drain()
        released.Step(1.0)
        if entry(released).Buffer.Length != 1 {
            return false
        }

        let repeatCell = InputEntryCell{value: "aaaaaa"}
        let repeat = entryDriver(repeatCell)
        repeat.Key(Key.End, false, false)
        repeat.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        repeat.Drain()
        repeat.Step(0.39)
        let beforeDelay = entry(repeat).Buffer.Length
        repeat.Step(0.01)
        let atDelay = entry(repeat).Buffer.Length
        repeat.Step(0.05)
        let oneTick = entry(repeat).Buffer.Length
        repeat.Input.QueueKeyRelease(Key.Backspace)
        repeat.Drain()
        repeat.Step(1.0)
        if beforeDelay != 5 || atDelay != 4 || oneTick != 3 || entry(repeat).Buffer.Length != 3 {
            return false
        }

        let stalledCell = InputEntryCell{value: "aaaaaa"}
        let stalled = entryDriver(stalledCell)
        stalled.Key(Key.End, false, false)
        stalled.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        stalled.Drain()
        stalled.Step(1.0)
        if entry(stalled).Buffer.Length != 4 {
            return false
        }

        let idleCell = InputEntryCell{value: "ab"}
        let idle = InputFixtureDriver(idleCell, 300, 100)
        idle.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        idle.Drain()
        idle.Press(10.0F, 10.0F)
        idle.Step(0.5)
        if entry(idle).Buffer != "ab" {
            return false
        }

        let buttons = InputButtonCell{}
        let buttonDriver = InputFixtureDriver(buttons, 300, 100)
        guard let initialRoot = buttonDriver.Window.Tree else {
            return false
        }
        guard let initialEnter = findByKey(initialRoot, "enter") else {
            return false
        }
        let buttonRect = initialEnter.Rect
        let labelRect = initialEnter.Children[0].Rect
        buttonDriver.Key(Key.Tab, false, false)
        buttonDriver.Update()
        if focusedKey(buttonDriver.Window.Tree) != "enter" {
            return false
        }
        guard let focusedRoot = buttonDriver.Window.Tree else {
            return false
        }
        guard let focusedEnter = findByKey(focusedRoot, "enter") else {
            return false
        }
        if !sameRect(buttonRect, focusedEnter.Rect) || !sameRect(labelRect, focusedEnter.Children[0].Rect) {
            return false
        }

        buttonDriver.Input.QueueKeyPress(Key.Enter, KeyModifiers{})
        buttonDriver.Drain()
        guard let enterRoot = buttonDriver.Window.Tree else {
            return false
        }
        guard let enter = findByKey(enterRoot, "enter") else {
            return false
        }
        if buttons.enterClicks != 1 || enter.Pressed || enter.Opacity != 1.0 {
            return false
        }
        buttonDriver.Step(1.0)
        if buttons.enterClicks != 1 {
            return false
        }
        buttonDriver.Input.QueueKeyRelease(Key.Enter)
        buttonDriver.Drain()
        if enter.Pressed || enter.Opacity != 1.0 {
            return false
        }

        buttonDriver.Key(Key.Tab, false, false)
        if focusedKey(buttonDriver.Window.Tree) != "space" {
            return false
        }
        buttonDriver.Input.QueueKeyPress(Key.Space, KeyModifiers{})
        buttonDriver.Drain()
        guard let spaceRoot = buttonDriver.Window.Tree else {
            return false
        }
        guard let space = findByKey(spaceRoot, "space") else {
            return false
        }
        if buttons.spaceClicks != 0 || !space.Pressed || space.Opacity != 0.5 {
            return false
        }
        buttonDriver.Step(1.0)
        if buttons.spaceClicks != 0 {
            return false
        }
        buttonDriver.Input.QueueKeyRelease(Key.Space)
        buttonDriver.Drain()
        if buttons.spaceClicks != 1 || space.Pressed || space.Opacity != 1.0 {
            return false
        }

        buttonDriver.Key(Key.Tab, false, false)
        buttonDriver.Input.QueueKeyPress(Key.Enter, KeyModifiers{})
        buttonDriver.Input.QueueKeyRelease(Key.Enter)
        buttonDriver.Drain()
        if focusedKey(buttonDriver.Window.Tree) != "generic" || buttons.genericClicks != 0 {
            return false
        }

        let cancelledCell = InputButtonCell{}
        let cancelled = InputFixtureDriver(cancelledCell, 300, 100)
        cancelled.Key(Key.Tab, false, false)
        cancelled.Key(Key.Tab, false, false)
        cancelled.Input.QueueKeyPress(Key.Space, KeyModifiers{})
        cancelled.Input.QueueKeyPress(Key.Tab, KeyModifiers{})
        cancelled.Input.QueueKeyRelease(Key.Space)
        cancelled.Drain()
        guard let cancelledRoot = cancelled.Window.Tree else {
            return false
        }
        guard let cancelledSpace = findByKey(cancelledRoot, "space") else {
            return false
        }
        if cancelledCell.spaceClicks != 0 || cancelledSpace.Pressed
        || focusedKey(cancelled.Window.Tree) != "generic" {
            return false
        }

        let hiddenCell = InputButtonCell{}
        let hidden = InputFixtureDriver(hiddenCell, 300, 100)
        hidden.Key(Key.Tab, false, false)
        hidden.Key(Key.Tab, false, false)
        hidden.Input.QueueKeyPress(Key.Space, KeyModifiers{})
        hidden.Drain()
        guard let pressedRoot = hidden.Window.Tree else {
            return false
        }
        guard let pressedSpace = findByKey(pressedRoot, "space") else {
            return false
        }
        if !pressedSpace.Focused || !pressedSpace.Pressed {
            return false
        }
        hiddenCell.HideSpace = true
        hiddenCell.RequestRebuild()
        hidden.Update()
        hidden.Input.QueueKeyRelease(Key.Space)
        hidden.Drain()
        return pressedSpace.Visibility == Visibility.Hidden && !pressedSpace.Focused
        && !pressedSpace.Pressed && hiddenCell.spaceClicks == 0
    }

    @Fact
    public func ControlledTextEntryKeepsFocus() -> UiTestThread.Check(check_ControlledTextEntryKeepsFocus)

    private func check_ControlledTextEntryKeepsFocus() bool {
        let cell = InputEntryCell{writeBack: true}
        let driver = entryDriver(cell)
        driver.Char("a")
        driver.Char("b")
        driver.Update()
        return entry(driver).Buffer == "ab" && cell.value == "ab" && entry(driver).Focused
    }

    @Fact
    public func TextEntryPointerSelectionLifecycle() -> UiTestThread.Check(check_TextEntryPointerSelectionLifecycle)

    private func check_TextEntryPointerSelectionLifecycle() bool {
        let click = entryDriver(InputEntryCell{value: "hello"})
        click.Press(190.0F, 10.0F)
        click.Release(190.0F, 10.0F)
        if entry(click).Caret != 5 {
            return false
        }
        click.Press(1.0F, 10.0F)
        click.Release(1.0F, 10.0F)
        if entry(click).Caret != 0 {
            return false
        }

        let drag = entryDriver(InputEntryCell{value: "hello"})
        drag.Press(1.0F, 10.0F)
        drag.Move(190.0F, 10.0F)
        drag.Release(190.0F, 10.0F)
        if entry(drag).Anchor != 0 || entry(drag).Caret != 5 {
            return false
        }

        let word = entryDriver(InputEntryCell{value: "foo bar"})
        word.Press(2.0F, 10.0F)
        word.Release(2.0F, 10.0F)
        word.Press(2.0F, 10.0F)
        word.Release(2.0F, 10.0F)
        if entry(word).Anchor != 0 || entry(word).Caret != 3 {
            return false
        }

        let slow = entryDriver(InputEntryCell{value: "foo bar"})
        slow.Press(2.0F, 10.0F)
        slow.Release(2.0F, 10.0F)
        slow.Step(0.5)
        slow.Press(2.0F, 10.0F)
        slow.Release(2.0F, 10.0F)
        if entry(slow).Anchor != entry(slow).Caret {
            return false
        }

        let replacingCell = InputEntryReplacementCell{}
        let replacing = InputFixtureDriver(replacingCell, 300, 100)
        replacing.Press(15.0F, 15.0F)
        guard let replacingTree = replacing.Window.Tree else {
            return false
        }
        let orphan = replacingTree.Children[0]
        let orphanCaret = orphan.Caret
        replacingCell.Increment()
        replacing.Update()
        replacing.Move(100.0F, 15.0F)
        if orphan.Caret != orphanCaret {
            return false
        }

        let two = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 300.0,
                    .Height: 100.0,
                    TextEntry{Key: "a", Value: "hello", Width: 200.0, Height: 30.0, FontSize: 16.0},
                    TextEntry{Key: "b", Value: "hello", Width: 200.0, Height: 30.0, FontSize: 16.0},
                }
            ),
            300,
            100
        )
        two.Press(10.0F, 28.5F)
        two.Release(10.0F, 28.5F)
        two.Press(10.0F, 31.5F)
        two.Release(10.0F, 31.5F)
        guard let twoTree = two.Window.Tree else {
            return false
        }
        return if twoTree.Children[1].Caret != twoTree.Children[1].Anchor {
            false
        } else {
            queuedPointerSelectionKeepsSdl3Order()
        }
    }

    @Fact
    public func ShiftWheelUsesHorizontalScrollChain() -> UiTestThread.Check(check_ShiftWheelUsesHorizontalScrollChain)

    private func check_ShiftWheelUsesHorizontalScrollChain() bool {
        let driver = InputFixtureDriver(InputAxisScrollCell{}, 100, 100)
        guard let root = driver.Window.Tree else {
            return false
        }
        let unit = InputPolicy.WheelUnit(false, GooTestInternals.scrollViewportWidth(root))
        driver.Input.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F, KeyModifiers.Shift)
        driver.Drain()
        if root.ScrollTargetX != unit || root.ScrollTargetY != 0.0F {
            return false
        }
        driver.Input.QueuePointerWheel(50.0F, 50.0F, 1.0F, -0.5F, KeyModifiers.Shift)
        driver.Drain()
        if root.ScrollTargetX != unit * 2.0F || root.ScrollTargetY != 0.0F {
            return false
        }

        let nested = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 100,
                    .Height: 100,
                    .OverflowX: Overflow.Scroll,
                    .OverflowY: Overflow.Hidden,
                    Container(){
                        .Width: 300,
                        .Height: 100,
                        .FlexShrink: 0,
                        .OverflowX: Overflow.Hidden,
                        .OverflowY: Overflow.Scroll,
                        Container{Width: 300, Height: 300, FlexShrink: 0},
                    },
                }
            ),
            100,
            100
        )
        guard let outer = nested.Window.Tree else {
            return false
        }
        let inner = outer.Children[0]
        nested.Input.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F, KeyModifiers.Shift)
        nested.Drain()
        if outer.ScrollTargetX != InputPolicy.WheelUnit(false, GooTestInternals.scrollViewportWidth(outer))
        || inner.ScrollTargetY != 0.0F {
            return false
        }
        nested.Wheel(50.0F, 50.0F, 0.0F, -1.0F)
        if inner.ScrollTargetY != InputPolicy.WheelUnit(true, GooTestInternals.scrollViewportHeight(inner)) {
            return false
        }
        outer.OverflowX = Overflow.Hidden
        let previous = inner.ScrollTargetY
        nested.Input.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F, KeyModifiers.Shift)
        nested.Drain()
        return inner.ScrollTargetY == previous
    }

    @Fact
    public func NestedWheelOwnershipAndBoundary() -> UiTestThread.Check(check_NestedWheelOwnershipAndBoundary)

    private func check_NestedWheelOwnershipAndBoundary() bool {
        let savedMac = InputPolicy.Mac
        InputPolicy.Mac = false
        try {
            let nested = InputFixtureDriver(InputNestedScrollCell{}, 200, 200)
            nested.Wheel(50.0F, 50.0F, 0.0F, -1.0F)
            guard let nestedRoot = nested.Window.Tree else {
                return false
            }
            guard let nestedInner = findByKey(nestedRoot, "inner") else {
                return false
            }
            if nestedInner.ScrollTargetY != InputPolicy.WheelUnit(
                true,
                GooTestInternals.scrollViewportHeight(nestedInner)
            ) ||
                nestedRoot.ScrollTargetY != 0.0F {
                return false
            }
            let innerUnit = InputPolicy.WheelUnit(true, GooTestInternals.scrollViewportHeight(nestedInner))
            let outerUnit = InputPolicy.WheelUnit(true, GooTestInternals.scrollViewportHeight(nestedRoot))
            ScrollState.To(nestedInner, 0.0F, GooTestInternals.maxScrollY(nestedInner) - innerUnit * 0.5F, true, false)
            nested.Wheel(50.0F, 50.0F, 0.0F, -1.0F)
            if nestedInner.ScrollTargetY != GooTestInternals.maxScrollY(nestedInner)
            || MathF.Abs(nestedRoot.ScrollTargetY - outerUnit * 0.5F) > 0.001F {
                return false
            }
            nested.Wheel(50.0F, 50.0F, 0.0F, -1.0F)
            if MathF.Abs(nestedRoot.ScrollTargetY - outerUnit * 1.5F) > 0.001F {
                return false
            }

            let sibling = InputFixtureDriver(InputNestedScrollCell{}, 200, 200)
            sibling.Wheel(50.0F, 150.0F, 0.0F, -1.0F)
            guard let siblingRoot = sibling.Window.Tree else {
                return false
            }
            guard let siblingInner = findByKey(siblingRoot, "inner") else {
                return false
            }
            if siblingInner.ScrollTargetY != 0.0F || siblingRoot.ScrollTargetY != InputPolicy.WheelUnit(
                true,
                GooTestInternals.scrollViewportHeight(siblingRoot)
            ) {
                return false
            }

            let boundary = InputFixtureDriver(InputNestedScrollCell{InnerFits: true}, 200, 200)
            boundary.Wheel(50.0F, 50.0F, 0.0F, -1.0F)
            guard let boundaryRoot = boundary.Window.Tree else {
                return false
            }
            guard let boundaryInner = findByKey(boundaryRoot, "inner") else {
                return false
            }
            if boundaryInner.ScrollTargetY != 0.0F || boundaryRoot.ScrollTargetY != InputPolicy.WheelUnit(
                true,
                GooTestInternals.scrollViewportHeight(boundaryRoot)
            ) {
                return false
            }

            let modifiers = KeyModifiers.Ctrl
            let regularEvents = List[string]()
            let regular = InputWheelCell{Events: regularEvents}
            let regularDriver = InputFixtureDriver(regular, 200, 100)
            regularDriver.PointerDown(25.0F, 50.0F, PointerButton.Middle)
            regularDriver.Drain()
            regularDriver.Input.QueuePointerWheel(150.0F, 50.0F, 0.0F, -3.0F, modifiers)
            regularDriver.Drain()
            regularDriver.Input.QueuePointerMove(150.0F, 50.0F, KeyModifiers{})
            regularDriver.Drain()
            for i in 0 ... 120 {
                regularDriver.Step(1.0 / 60.0)
            }
            regularDriver.PointerDown(150.0F, 50.0F, PointerButton.Primary)
            regularDriver.PointerUp(150.0F, 50.0F, PointerButton.Primary)
            regularDriver.Drain()
            if !wheelEventsMatch(regularEvents, []string{"item:50:50:0:-3:1", "scroll:50:50:0:-3:1",}) ||
                regular.CaptureMoves != 1 ||
                regular.FirstClicks != 0 ||
                regular.SecondClicks != 1 {
                return false
            }

            let preventedEvents = List[string]()
            let prevented = InputWheelCell{Events: preventedEvents, PreventDefault: true}
            let preventedDriver = InputFixtureDriver(prevented, 200, 100)
            preventedDriver.PointerDown(25.0F, 50.0F, PointerButton.Middle)
            preventedDriver.Drain()
            preventedDriver.Input.QueuePointerWheel(150.0F, 50.0F, 0.0F, -3.0F, modifiers)
            preventedDriver.Drain()
            preventedDriver.Input.QueuePointerMove(150.0F, 50.0F, KeyModifiers{})
            preventedDriver.Drain()
            for i in 0 ... 120 {
                preventedDriver.Step(1.0 / 60.0)
            }
            preventedDriver.PointerDown(150.0F, 50.0F, PointerButton.Primary)
            preventedDriver.PointerUp(150.0F, 50.0F, PointerButton.Primary)
            preventedDriver.Drain()
            if !wheelEventsMatch(preventedEvents, []string{"item:50:50:0:-3:1", "scroll:50:50:0:-3:1",}) ||
                prevented.CaptureMoves != 1 ||
                prevented.FirstClicks != 1 ||
                prevented.SecondClicks != 0 {
                return false
            }

            let stoppedEvents = List[string]()
            let stopped = InputWheelCell{Events: stoppedEvents, StopPropagation: true}
            let stoppedDriver = InputFixtureDriver(stopped, 200, 100)
            stoppedDriver.PointerDown(25.0F, 50.0F, PointerButton.Middle)
            stoppedDriver.Drain()
            stoppedDriver.Input.QueuePointerWheel(150.0F, 50.0F, 0.0F, -3.0F, modifiers)
            stoppedDriver.Drain()
            stoppedDriver.Input.QueuePointerMove(150.0F, 50.0F, KeyModifiers{})
            stoppedDriver.Drain()
            for i in 0 ... 120 {
                stoppedDriver.Step(1.0 / 60.0)
            }
            stoppedDriver.PointerDown(150.0F, 50.0F, PointerButton.Primary)
            stoppedDriver.PointerUp(150.0F, 50.0F, PointerButton.Primary)
            stoppedDriver.Drain()
            return wheelEventsMatch(stoppedEvents, []string{"item:50:50:0:-3:1"})
            && stopped.CaptureMoves == 1 && stopped.FirstClicks == 0 && stopped.SecondClicks == 1
        } finally {
            InputPolicy.Mac = savedMac
        }
    }

    @Fact
    public func DisabledWheelReachesEnabledAncestorsWithoutCrossingModalScope() -> UiTestThread.Check(
        check_DisabledWheelReachesEnabledAncestorsWithoutCrossingModalScope
    )

    private func check_DisabledWheelReachesEnabledAncestorsWithoutCrossingModalScope() bool {
        let cell = InputDisabledWheelCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 100),}
        window.UpdateTree()
        guard let root = window.Tree, let scroller = cell.ScopeHandle.AttachedNode() else {
            return false
        }
        if GooTestInternals.maxScrollY(root) <= 0.0F || GooTestInternals.maxScrollY(scroller) <= 0.0F {
            return false
        }
        window.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
        window.DrainQueuedInputForTest()
        if cell.RowWheels != 0 || cell.ScopeWheels != 1 || cell.OuterWheels != 1
        || scroller.ScrollTargetY <= 0.0F || root.ScrollTargetY != 0.0F {
            return false
        }

        let disabledCell = InputDisabledWheelCell{}
        let disabledWindow = Window{Root: disabledCell, Size: LayoutSize(100, 100),}
        disabledWindow.UpdateTree()
        guard let disabledRoot = disabledWindow.Tree,
        let disabledScroller = disabledCell
            .ScopeHandle
            .AttachedNode() else {
            return false
        }
        disabledScroller.Disabled = true
        disabledWindow.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
        disabledWindow.DrainQueuedInputForTest()
        if disabledCell.RowWheels != 0 || disabledCell.ScopeWheels != 0
        || disabledCell.OuterWheels != 1 || disabledScroller.ScrollTargetY != 0.0F
        || disabledRoot.ScrollTargetY <= 0.0F {
            return false
        }

        let modalCell = InputDisabledWheelCell{}
        let modalWindow = Window{Root: modalCell, Size: LayoutSize(100, 100),}
        modalWindow.UpdateTree()
        guard let modalRoot = modalWindow.Tree, let modalScroller = modalCell.ScopeHandle.AttachedNode() else {
            return false
        }
        using let modalRegistration = modalCell.ScopeHandle.FocusScope(FocusScopeOptions{Modal: true})
        modalCell.DisableScopeOnWheel = true
        modalWindow.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
        modalWindow.InputForTest.QueuePointerWheel(50.0F, 50.0F, 0.0F, -1.0F)
        modalWindow.DrainQueuedInputForTest()
        return modalCell.RowWheels == 0 && modalCell.ScopeWheels == 1
        && modalCell.OuterWheels == 0 && modalScroller.Disabled
        && modalScroller.FocusScopeBoundary && modalRoot.ScrollTargetY == 0.0F
    }

    @Fact
    public func UnhandledWheelStaysPresentationIdle() -> UiTestThread.Check(check_UnhandledWheelStaysPresentationIdle)

    private func check_UnhandledWheelStaysPresentationIdle() bool {
        let window = Window{
            Root: SizedRootFixture(() -> Container{Width: 100, Height: 100}),
            Size: LayoutSize(100, 100),
        }
        window.UpdateTree()
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.QueuePointerWheel(50.0F, 50.0F, 0.0F, 1.0F)
        let changed = input.Drain(window.Tree, resolver, 0.0, nil)
        return !changed && !window.UpdateTree(0.0)
    }

    private func wheelEventsMatch(actual List[string], expected[]string) bool {
        if actual.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if actual[i] != expected[i] {
                return false
            }
        }
        return true
    }

    @Fact
    public func ScrollStateSurvivesRebuild() -> UiTestThread.Check(check_ScrollStateSurvivesRebuild)

    private func check_ScrollStateSurvivesRebuild() bool {
        let cell = InputScrollStateCell{}
        let driver = InputFixtureDriver(cell, 100, 100)
        guard let root = driver.Window.Tree else {
            return false
        }
        guard let list = findByKey(root, "list") else {
            return false
        }
        list.ScrollY = 40.0F
        list.ScrollTargetY = 40.0F
        cell.Grow()
        driver.Update()
        guard let afterRoot = driver.Window.Tree else {
            return false
        }
        guard let after = findByKey(afterRoot, "list") else {
            return false
        }
        return after == list && after.ScrollY == 40.0F
    }

    @Fact
    public func AxisOverflowInteractionContract() -> UiTestThread.Check(check_AxisOverflowInteractionContract)

    private func check_AxisOverflowInteractionContract() bool {
        let cell = InputAxisScrollCell{}
        let driver = InputFixtureDriver(cell, 100, 100)
        driver.Wheel(50.0F, 50.0F, 1.0F, -1.0F)
        guard let scroll = driver.Window.Tree else {
            return false
        }
        if scroll.ScrollTargetX != InputPolicy.WheelUnit(false, GooTestInternals.scrollViewportWidth(scroll)) ||
            scroll.ScrollTargetY != 0.0F {
            return false
        }
        scroll.ScrollX = scroll.ScrollTargetX
        cell.HideX()
        driver.Update()
        guard let reset = driver.Window.Tree else {
            return false
        }
        if reset.OverflowX != Overflow.Hidden || reset.ScrollX != 0.0F
        || reset.ScrollTargetX != 0.0F || reset.ScrollBarAlpha != 0.0F {
            return false
        }

        var sideClicks = 0
        var bottomClicks = 0
        let root = Node{
            Kind: NodeKind.Container,
            Rect: Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 100.0F},
            OverflowX: Overflow.Visible,
            OverflowY: Overflow.Hidden,
        }
        let side = Node{
            Kind: NodeKind.Button,
            Rect: Rect{X: 120.0F, Y: 20.0F, W: 30.0F, H: 30.0F},
            OnClick: () -> {
                sideClicks++
            },
        }
        let bottom = Node{
            Kind: NodeKind.Button,
            Rect: Rect{X: 20.0F, Y: 120.0F, W: 30.0F, H: 30.0F},
            OnClick: () -> {
                bottomClicks++
            },
        }
        root.AddChild(side)
        root.AddChild(bottom)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.QueuePointerPress(125.0F, 25.0F)
        input.QueuePointerRelease(125.0F, 25.0F)
        input.QueuePointerPress(25.0F, 125.0F)
        input.QueuePointerRelease(25.0F, 125.0F)
        input.Drain(root, resolver, 0.0, nil)
        let chain = List[NodeMount]()
        GooTestInternals.hitChainInto(root, 125.0F, 25.0F, chain)
        if chain.Count != 2 || chain[0].Current != root || chain[1].Current != side
        || GooTestInternals.hitTopmost(root, 125.0F, 25.0F) != side
        || sideClicks != 1 || bottomClicks != 0 {
            return false
        }

        root.OverflowX = Overflow.Hidden
        root.OverflowY = Overflow.Visible
        input.QueuePointerPress(125.0F, 25.0F)
        input.QueuePointerRelease(125.0F, 25.0F)
        input.QueuePointerPress(25.0F, 125.0F)
        input.QueuePointerRelease(25.0F, 125.0F)
        input.Drain(root, resolver, 1.0, nil)
        return GooTestInternals.hitTopmost(root, 125.0F, 25.0F) == nil
        && GooTestInternals.hitTopmost(root, 25.0F, 125.0F) == bottom
        && sideClicks == 1 && bottomClicks == 1
    }

    @Fact
    public func MacShortcutPolicyRoutesCommandAndOptionWord() -> UiTestThread.Check(
        check_MacShortcutPolicyRoutesCommandAndOptionWord
    )

    private func check_MacShortcutPolicyRoutesCommandAndOptionWord() bool {
        let saved = InputPolicy.Mac
        InputPolicy.Mac = true
        try {
            let driver = entryDriver(InputEntryCell{value: "foo bar"})
            driver.Key(Key.End, KeyModifiers{})
            driver.Key(Key.Left, KeyModifiers.Alt)
            if entry(driver).Caret != 4 {
                return false
            }
            driver.Key(Key.Left, KeyModifiers.Ctrl)
            if entry(driver).Caret != 4 {
                return false
            }
            driver.Key(Key.Left, KeyModifiers.None)
            if entry(driver).Caret != 3 {
                return false
            }
            driver.Key(Key.A, KeyModifiers.Super)
            driver.Char("Z")
            if entry(driver).Buffer != "Z" {
                return false
            }
            driver.Key(Key.A, KeyModifiers.Ctrl)
            driver.Char("y")
            if entry(driver).Buffer != "Zy" {
                return false
            }
            driver.Key(Key.Backspace, KeyModifiers.Alt)
            return entry(driver).Buffer == ""
        } finally {
            InputPolicy.Mac = saved
        }
    }

    @Fact
    public func MacWheelUnitScrollsTenPerUnit() -> UiTestThread.Check(check_MacWheelUnitScrollsTenPerUnit)

    private func check_MacWheelUnitScrollsTenPerUnit() bool {
        let saved = InputPolicy.Mac
        InputPolicy.Mac = true
        try {
            let driver = InputFixtureDriver(InputAxisScrollCell{}, 100, 100)
            driver.Wheel(50.0F, 50.0F, 1.0F, 0.0F)
            guard let scroll = driver.Window.Tree else {
                return false
            }
            if scroll.ScrollTargetX != 10.0F {
                return false
            }
            driver.Wheel(50.0F, 50.0F, 0.5F, 0.0F)
            if scroll.ScrollTargetX != 15.0F {
                return false
            }
            InputPolicy.Mac = false
            driver.Input.SetWheelScrollScale(2.0F)
            driver.Wheel(50.0F, 50.0F, 1.0F, 0.0F)
            return scroll.ScrollTargetX == 15.0F + InputPolicy.WheelUnit(
                false,
                GooTestInternals.scrollViewportWidth(scroll)
            ) * 2.0F
        } finally {
            InputPolicy.Mac = saved
        }
    }

    private func entryDriver(cell InputEntryCell) InputFixtureDriver {
        let driver = InputFixtureDriver(cell, 300, 100)
        driver.Press(10.0F, 10.0F)
        driver.Release(10.0F, 10.0F)
        return driver
    }

    private func entry(driver InputFixtureDriver) Node -> driver.Window.Tree!!.Children[0]

    private func focusLossClearsInputState() bool {
        let cell = InputEntryCell{value: "ab"}
        let driver = InputFixtureDriver(cell, 300, 100)
        driver.Input.QueuePointerPress(10.0F, 10.0F)
        driver.Input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        driver.Drain()
        let current = entry(driver)
        if !current.Focused || !current.Pressed {
            return false
        }
        let buffer = current.Buffer
        let caret = current.Caret
        driver.FocusLost()
        driver.Input.QueuePointerMove(190.0F, 10.0F)
        driver.Drain()
        driver.Step(1.0)
        if current.Focused
        || current.Pressed
        || current.Buffer != buffer
        || current.Caret != caret {
            return false
        }
        let queued = InputFixtureDriver(InputEntryCell{value: "queued"}, 300, 100)
        queued.Input.QueuePointerPress(77, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
        queued.Input.FocusLost(queued.Window.Tree, queued.Resolver)
        queued.Drain()
        let untouched = entry(queued)
        if untouched.Focused || untouched.Pressed || queued.Input.FocusedNode() != nil {
            return false
        }
        queued.Input.QueuePointerRelease(77, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
        queued.Drain()
        return !untouched.Focused && !untouched.Pressed
        && queued.Input.FocusedNode() == nil
    }

    private func queuedPointerSelectionKeepsSdl3Order() bool {
        let driver = InputFixtureDriver(InputEntryCell{value: "hello"}, 300, 100)
        driver.Input.QueuePointerPress(1.0F, 10.0F)
        driver.Input.QueuePointerMove(190.0F, 10.0F)
        driver.Input.QueuePointerRelease(190.0F, 10.0F)
        driver.Drain()
        let current = entry(driver)
        return current.Anchor == 0 && current.Caret == 5
    }

    @Fact
    public func PointerSelectsDeepestResolvedCursorAndClearsIt() -> UiTestThread.Check(
        check_PointerSelectsDeepestResolvedCursorAndClearsIt
    )

    private func check_PointerSelectsDeepestResolvedCursorAndClearsIt() bool {
        let driver = InputFixtureDriver(
            SizedRootFixture(
                () -> Container(){
                    .Width: 200.0,
                    .Height: 200.0,
                    .Cursor: Cursor.Move,
                    Container{
                        Width: 50.0,
                        Height: 50.0,
                        Cursor: Cursor.Pointer,
                        HoverStyle: Style{Cursor: Cursor.Text}
                    },
                }
            ),
            300,
            200
        )
        if driver.Input.CurrentCursor() != Cursor.Default {
            return false
        }
        driver.Move(25.0F, 25.0F)
        if driver.Input.CurrentCursor() != Cursor.Text {
            return false
        }
        driver.Move(150.0F, 100.0F)
        if driver.Input.CurrentCursor() != Cursor.Move {
            return false
        }
        driver.Move(250.0F, 100.0F)
        if driver.Input.CurrentCursor() != Cursor.Default {
            return false
        }
        driver.Move(25.0F, 25.0F)
        driver.FocusLost()
        return driver.Input.CurrentCursor() == Cursor.Default
    }

    private func focusedKey(root Node?) string {
        guard let tree = root else {
            return ""
        }
        for child in tree.Children {
            if child.Focused {
                return child.Key ?? ""
            }
        }
        return ""
    }

    @Fact
    public func KeyboardCallbacksBubbleStopAndRepeat() -> UiTestThread.Check(check_KeyboardCallbacksBubbleStopAndRepeat)

    private func check_KeyboardCallbacksBubbleStopAndRepeat() bool {
        let events = List[string]()
        var stale KeyEvent
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 30,
                .OnFocus: (e FocusEvent) -> {
                    events.Add("focus:root")
                },
                .OnBlur: (e FocusEvent) -> {
                    events.Add("blur:root")
                },
                .OnKeyDown: (e KeyEvent) -> {
                    events.Add(
                        "down:root:" + e.Key.ToString() + ":" + (e.Modifiers.HasCtrl ? "1" : "0")
                        + ":" + (e.Repeat ? "1" : "0")
                    )
                    return e.Key == Key.Left
                },
                .OnKeyUp: (e KeyEvent) -> {
                    events.Add("up:root:" + e.Key.ToString() + ":" + (e.Modifiers.HasAlt ? "1" : "0"))
                    return false
                },
                Container{
                    Width: 100,
                    Height: 30,
                    Focusable: true,
                    OnFocus: (e FocusEvent) -> {
                        events.Add("focus:leaf")
                    },
                    OnBlur: (e FocusEvent) -> {
                        events.Add("blur:leaf")
                    },
                    OnKeyDown: (e KeyEvent) -> {
                        events.Add(
                            "down:leaf:" + e.Key.ToString() + ":" + (e.Modifiers.HasCtrl ? "1" : "0")
                            + ":" + (e.Repeat ? "1" : "0")
                        )
                        if e.Key == Key.A {
                            stale = e
                        }
                        if e.Key == Key.B {
                            e.StopPropagation()
                        }
                        return false
                    },
                    OnKeyUp: (e KeyEvent) -> {
                        events.Add("up:leaf:" + e.Key.ToString() + ":" + (e.Modifiers.HasAlt ? "1" : "0"))
                        return false
                    },
                },
            }
        )
        let resolver = Resolver{}
        let keyboard = InputCoordinator()
        keyboard.FocusElement(resolver, root.Children[0])
        keyboard.QueueKeyPress(Key.A, KeyModifiers.Ctrl)
        keyboard.QueueKeyPress(Key.B, KeyModifiers{})
        keyboard.QueueKeyPress(Key.Left, KeyModifiers{})
        keyboard.QueueKeyRelease(Key.Left, KeyModifiers.Alt)
        keyboard.Drain(root, resolver, 0.0, nil)
        keyboard.QueueKeyPress(Key.Left, KeyModifiers{})
        keyboard.Drain(root, resolver, 0.0, nil)
        keyboard.Step(root, resolver, 0.5)
        keyboard.QueueKeyRelease(Key.Left, KeyModifiers{})
        keyboard.Drain(root, resolver, 0.0, nil)
        stale.StopPropagation()
        stale.PreventDefault()
        keyboard.QueueKeyPress(Key.C, KeyModifiers{})
        keyboard.Drain(root, resolver, 0.0, nil)
        keyboard.ClearEditorFocus(resolver)
        let expected = []string{
            "focus:leaf",
            "focus:root",
            "down:leaf:A:1:0",
            "down:root:A:1:0",
            "down:leaf:B:0:0",
            "down:leaf:Left:0:0",
            "down:root:Left:0:0",
            "up:leaf:Left:1",
            "up:root:Left:1",
            "down:leaf:Left:0:0",
            "down:root:Left:0:0",
            "down:leaf:Left:0:1",
            "down:root:Left:0:1",
            "up:leaf:Left:0",
            "up:root:Left:0",
            "down:leaf:C:0:0",
            "down:root:C:0:0",
            "blur:leaf",
            "blur:root",
        }
        if events.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        return true
    }

    @Fact
    public func KeyboardDefaultPreventionPreservesTextAndButtonRelease() -> UiTestThread.Check(
        check_KeyboardDefaultPreventionPreservesTextAndButtonRelease
    )

    private func check_KeyboardDefaultPreventionPreservesTextAndButtonRelease() bool {
        let input = InputCoordinator()
        var buttonClicks = 0
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 100,
                .Height: 60,
                TextEntry{
                    Key: "entry",
                    Value: "x",
                    Width: 100,
                    Height: 30,
                    OnKeyDown: (e KeyEvent) -> {
                        if e.Key == Key.Backspace || e.Key == Key.Tab {
                            e.PreventDefault()
                        }
                        return false
                    },
                },
                TextEntry{Key: "second", Value: "y", Width: 100, Height: 30},
                Button{
                    Key: "button",
                    Width: 100,
                    Height: 30,
                    OnKeyUp: (e KeyEvent) -> {
                        if e.Key == Key.Space {
                            e.PreventDefault()
                        }
                        return false
                    },
                    OnKeyDown: (e KeyEvent) -> {
                        if e.Key == Key.Enter {
                            e.PreventDefault()
                        }
                        return false
                    },
                    OnClick: () -> {
                        buttonClicks++
                    },
                },
            }
        )
        let resolver = Resolver{}
        let entry = root.Children[0]
        let button = root.Children[2]
        input.FocusElement(resolver, entry)
        input.QueueKeyPress(Key.Backspace, KeyModifiers{})
        input.Drain(root, resolver, 0, nil)
        if entry.Buffer != "x" {
            return false
        }
        input.QueueKeyPress(Key.Tab, KeyModifiers{})
        input.Drain(root, resolver, 0, nil)
        if !entry.Focused {
            return false
        }
        input.FocusElement(resolver, button)
        input.QueueKeyPress(Key.Enter, KeyModifiers{})
        input.QueueKeyPress(Key.Space, KeyModifiers{})
        input.QueueKeyRelease(Key.Space)
        input.Drain(root, resolver, 0, nil)
        return buttonClicks == 0 && !button.Pressed
    }

    @Fact
    public func KeyboardShortcutTextAndCompositionArbitration() -> UiTestThread.Check(
        check_KeyboardShortcutTextAndCompositionArbitration
    )

    private func check_KeyboardShortcutTextAndCompositionArbitration() bool {
        var shortcuts int32
        var bindings int32
        var composingKeys int32
        let received = List[string]()
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    if e.IsComposing {
                        composingKeys++
                        return false
                    }
                    if e.Key == Key.P {
                        shortcuts++
                        e.PreventDefault()
                        return false
                    }
                    if e.Is(Key.B) {
                        bindings++
                        return true
                    }
                    return false
                },
                Ime: TextIme{
                    OnInput: (value string) -> {
                        received.Add(value)
                    },
                    OnComposition: (e TextCompositionEvent) -> { },
                },
            }
        )
        let resolver = Resolver{}
        let input = InputCoordinator()
        input.FocusElement(resolver, root)
        input.QueueKeyPress(Key.P, KeyModifiers{})
        input.QueueText("p")
        input.QueueKeyRelease(Key.P)
        input.QueueKeyPress(Key.B, KeyModifiers{})
        input.QueueText("b")
        input.QueueKeyRelease(Key.B)
        input.QueueKeyPress(Key.Q, KeyModifiers{})
        input.QueueText("q")
        input.QueueComposition("に", 0, 1)
        input.QueueKeyPress(Key.P, KeyModifiers{})
        input.QueueCompositionCancel()
        input.QueueText("日本語")
        input.Drain(root, resolver, 0.0, nil)
        if shortcuts != 1 || bindings != 1 || composingKeys != 1
        || received.Count != 2 || received[0] != "q" || received[1] != "日本語" {
            return false
        }

        let entry = Reconciler{Res: Resolver{}}.Mount(TextEntry{Value: ""})
        let entryInput = InputCoordinator()
        entryInput.FocusElement(resolver, entry)
        entryInput.QueueComposition("に", 0, 1)
        entryInput.QueueText("日本語")
        entryInput.Drain(entry, resolver, 0.0, nil)
        return entry.Buffer == "日本語"
    }

    @Fact
    public func KeyboardCallbackFailuresCleanUpAndKeepQueuedSuffix() -> UiTestThread.Check(
        check_KeyboardCallbackFailuresCleanUpAndKeepQueuedSuffix
    )

    private func check_KeyboardCallbackFailuresCleanUpAndKeepQueuedSuffix() bool {
        let input = InputCoordinator()
        var releaseThrows = true
        var buttonClicks = 0
        var queuedSuffix = 0
        let button = Reconciler{Res: Resolver{}}.Mount(
            Button{
                Width: 100,
                Height: 30,
                OnKeyUp: (e KeyEvent) -> {
                    if releaseThrows {
                        releaseThrows = false
                        throw InvalidOperationException("key up")
                    }
                    return false
                },
                OnKeyDown: (e KeyEvent) -> {
                    if e.Key == Key.A {
                        queuedSuffix++
                    }
                    return false
                },
                OnClick: () -> {
                    buttonClicks++
                },
            }
        )
        let resolver = Resolver{}
        input.FocusElement(resolver, button)
        input.QueueKeyPress(Key.Space, KeyModifiers{})
        input.QueueKeyRelease(Key.Space)
        input.QueueKeyPress(Key.A, KeyModifiers{})
        var threw = false
        try {
            input.Drain(button, resolver, 0, nil)
        } catch (e Exception) {
            threw = true
        }
        if !threw || button.Pressed || buttonClicks != 0 {
            return false
        }
        input.Drain(button, resolver, 0, nil)
        if queuedSuffix != 1 {
            return false
        }

        var repeatThrows = true
        let repeatRoot = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 30,
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    if e.Repeat && repeatThrows {
                        repeatThrows = false
                        throw InvalidOperationException("repeat")
                    }
                    return e.Key == Key.Left
                },
            }
        )
        let repeatKeyboard = InputCoordinator()
        repeatKeyboard.FocusElement(resolver, repeatRoot)
        repeatKeyboard.QueueKeyPress(Key.Left, KeyModifiers{})
        repeatKeyboard.Drain(repeatRoot, resolver, 0.0, nil)
        threw = false
        try {
            repeatKeyboard.Step(repeatRoot, resolver, 0.5)
        } catch (e Exception) {
            threw = true
        }
        return threw && repeatKeyboard.NextTickDeadlineSeconds() >= 0.99
    }

    @Fact
    public func CallbackReplacementUsesNewestDelegateWithoutInputEffect() -> UiTestThread.Check(
        check_CallbackReplacementUsesNewestDelegateWithoutInputEffect
    )

    private func check_CallbackReplacementUsesNewestDelegateWithoutInputEffect() bool {
        var directCalls int32
        let direct = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 10,
                Height: 10,
                OnWheel: (e WheelEvent) -> {
                    directCalls = directCalls + 1
                },
            }
        )
        let directDiff = Reconciler{Res: Resolver{}}
        directDiff.Diff(
            direct,
            Container{
                Width: 10,
                Height: 10,
                OnWheel: (e WheelEvent) -> {
                    directCalls = directCalls + 10
                },
            }
        )
        if (int32(directDiff.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        guard let wheel = direct.OnWheel else {
            return false
        }
        wheel(WheelEvent{})
        if directCalls != 10 {
            return false
        }

        let callbacks = (increment int32) -> Container{
            Width: 10,
            Height: 10,
            OnClick: () -> {
                directCalls += increment
            },
            OnPointerDown: (_ PointerEvent) -> {
                directCalls += increment
            },
            OnPointerMove: (_ PointerEvent) -> {
                directCalls += increment
            },
            OnPointerUp: (_ PointerEvent) -> {
                directCalls += increment
            },
            OnPointerCancel: (_ PointerEvent) -> {
                directCalls += increment
            },
            OnWheel: (_ WheelEvent) -> {
                directCalls += increment
            },
        }
        let batchAdded = Reconciler{Res: Resolver{}}
        batchAdded.Diff(direct, callbacks(1))
        if (int32(batchAdded.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }
        let batchReplaced = Reconciler{Res: Resolver{}}
        batchReplaced.Diff(direct, callbacks(10))
        if (int32(batchReplaced.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        directCalls = 0
        direct.OnClick?.Invoke()
        direct.OnPointerDown?.Invoke(PointerEvent{})
        direct.OnPointerMove?.Invoke(PointerEvent{})
        direct.OnPointerUp?.Invoke(PointerEvent{})
        direct.OnPointerCancel?.Invoke(PointerEvent{})
        direct.OnWheel?.Invoke(WheelEvent{})
        if directCalls != 60 {
            return false
        }
        let batchRemoved = Reconciler{Res: Resolver{}}
        batchRemoved.Diff(direct, Container{Width: 10, Height: 10})
        if (int32(batchRemoved.Effects) & int32(ReconcileEffects.Input)) == 0
        || direct.OnClick != nil || direct.OnPointerDown != nil || direct.OnPointerMove != nil
        || direct.OnPointerUp != nil || direct.OnPointerCancel != nil || direct.OnWheel != nil {
            return false
        }

        let directPresence = Reconciler{Res: Resolver{}}.Mount(Container{Width: 10, Height: 10})
        let directAdded = Reconciler{Res: Resolver{}}
        directAdded.Diff(directPresence, Container{Width: 10, Height: 10, OnPointerDown: (e PointerEvent) -> { }})
        if (int32(directAdded.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }
        let directRemoved = Reconciler{Res: Resolver{}}
        directRemoved.Diff(directPresence, Container{Width: 10, Height: 10})
        if (int32(directRemoved.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }

        var keyCalls int32
        let sparse = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 10,
                Height: 10,
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    keyCalls = keyCalls + 1
                    return false
                },
                OnFocus: (e FocusEvent) -> {
                    keyCalls = keyCalls + 1
                },
            }
        )
        let sparseDiff = Reconciler{Res: Resolver{}}
        sparseDiff.Diff(
            sparse,
            Container{
                Width: 10,
                Height: 10,
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    keyCalls = keyCalls + 10
                    return false
                },
                OnFocus: (e FocusEvent) -> {
                    keyCalls = keyCalls + 100
                },
            }
        )
        if (int32(sparseDiff.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        guard let key = InputCallbacks.KeyDown(sparse) else {
            return false
        }
        guard let focus = InputCallbacks.Focus(sparse) else {
            return false
        }
        key(KeyEvent{Key: Key.A})
        focus(FocusEvent{})
        if keyCalls != 110 {
            return false
        }

        let sparsePresence = Reconciler{Res: Resolver{}}
        sparsePresence.Diff(sparse, Container{Width: 10, Height: 10, Focusable: true, OnKeyUp: (e KeyEvent) -> false,})
        if (int32(sparsePresence.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }

        var hoverCalls int32
        let hover = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 10,
                Height: 10,
                OnPointerEnter: (e PointerEvent) -> {
                    hoverCalls = hoverCalls + 1
                },
                OnPointerLeave: (e PointerEvent) -> {
                    hoverCalls = hoverCalls + 10
                },
            }
        )
        let hoverReplacement = Reconciler{Res: Resolver{}}
        hoverReplacement.Diff(
            hover,
            Container{
                Width: 10,
                Height: 10,
                OnPointerEnter: (e PointerEvent) -> {
                    hoverCalls = hoverCalls + 100
                },
                OnPointerLeave: (e PointerEvent) -> {
                    hoverCalls = hoverCalls + 1_000
                },
            }
        )
        if (int32(hoverReplacement.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        guard let enter = InputCallbacks.PointerEnter(hover) else {
            return false
        }
        guard let leave = InputCallbacks.PointerLeave(hover) else {
            return false
        }
        enter(PointerEvent{})
        leave(PointerEvent{})
        if hoverCalls != 1_100 {
            return false
        }
        let hoverPresence = Reconciler{Res: Resolver{}}
        hoverPresence.Diff(hover, Container{Width: 10, Height: 10})
        if (int32(hoverPresence.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }

        var entryCalls int32
        let entry = Reconciler{Res: Resolver{}}.Mount(
            TextEntry{
                Value: "value",
                OnChange: (value string) -> {
                    entryCalls = entryCalls + 1
                },
            }
        )
        let entryDiff = Reconciler{Res: Resolver{}}
        entryDiff.Diff(
            entry,
            TextEntry{
                Value: "value",
                OnChange: (value string) -> {
                    entryCalls = entryCalls + 10
                },
            }
        )
        if (int32(entryDiff.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        guard let change = entry.OnChange else {
            return false
        }
        change("next")
        if entryCalls != 10 {
            return false
        }

        var textCalls int32
        let text = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 10,
                Height: 10,
                Focusable: true,
                Ime: TextIme{
                    OnInput: (value string) -> {
                        textCalls++
                    },
                },
            }
        )
        let textDiff = Reconciler{Res: Resolver{}}
        textDiff.Diff(
            text,
            Container{
                Width: 10,
                Height: 10,
                Focusable: true,
                Ime: TextIme{
                    OnInput: (value string) -> {
                        textCalls = textCalls + 10
                    },
                },
            }
        )
        if (int32(textDiff.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        guard let onText = TextInputCallbacks.TextInput(text) else {
            return false
        }
        onText("value")
        if textCalls != 10 {
            return false
        }

        let textPresence = Reconciler{Res: Resolver{}}
        textPresence.Diff(text, Container{Width: 10, Height: 10, Focusable: true})
        if (int32(textPresence.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }

        var pairedCalls int32
        let paired = Reconciler{Res: Resolver{}}.Mount(Container{Width: 10, Height: 10, Focusable: true,})
        let pairedPresence = Reconciler{Res: Resolver{}}
        pairedPresence.Diff(
            paired,
            Container{
                Width: 10,
                Height: 10,
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    pairedCalls++
                    return false
                },
                Ime: TextIme{
                    OnInput: (value string) -> {
                        pairedCalls = pairedCalls + 10
                    },
                },
            }
        )
        if (int32(pairedPresence.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }
        let pairedReplacement = Reconciler{Res: Resolver{}}
        pairedReplacement.Diff(
            paired,
            Container{
                Width: 10,
                Height: 10,
                Focusable: true,
                OnKeyDown: (e KeyEvent) -> {
                    pairedCalls = pairedCalls + 100
                    return false
                },
                Ime: TextIme{
                    OnInput: (value string) -> {
                        pairedCalls = pairedCalls + 1_000
                    },
                },
            }
        )
        if (int32(pairedReplacement.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        guard let pairedKey = InputCallbacks.KeyDown(paired) else {
            return false
        }
        guard let pairedText = TextInputCallbacks.TextInput(paired) else {
            return false
        }
        pairedKey(KeyEvent{Key: Key.A})
        pairedText("value")
        return pairedCalls == 1_100
    }

    @Fact
    public func RoutedKeyCallbackRebuildStaysPresentationIdle() -> UiTestThread.Check(
        check_RoutedKeyCallbackRebuildStaysPresentationIdle
    )

    private func check_RoutedKeyCallbackRebuildStaysPresentationIdle() bool {
        let cell = InputRoutedCallbackCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 30),}
        window.UpdateTree()
        guard let root = window.Tree else {
            return false
        }
        let input = InputCoordinator()
        let resolver = Resolver{}
        if !input.FocusElement(resolver, root) {
            return false
        }
        input.QueueKeyPress(Key.Left, KeyModifiers{})
        let pressed = input.Drain(window.Tree, resolver, 0.0, nil)
        let repeated = input.Step(window.Tree, resolver, 0.5)
        return !pressed && !repeated && cell.Calls == 1 && !window.UpdateTree(0.5)
    }

    @Fact
    public func GenericTextCallbackRebuildStaysPresentationIdle() -> UiTestThread.Check(
        check_GenericTextCallbackRebuildStaysPresentationIdle
    )

    private func check_GenericTextCallbackRebuildStaysPresentationIdle() bool {
        let cell = InputGenericTextCallbackCell{}
        let window = Window{Root: cell, Size: LayoutSize(100, 30),}
        window.UpdateTree()
        guard let root = window.Tree else {
            return false
        }
        let input = InputCoordinator()
        let resolver = Resolver{}
        if !input.FocusElement(resolver, root) {
            return false
        }
        input.QueueText("x")
        let changed = input.Drain(window.Tree, resolver, 0.0, nil)
        return !changed && cell.Calls == 1 && !window.UpdateTree(0.0)
    }

    @Fact
    public func FocusCallbacksCoverUnavailableRemovalAndReentry() -> UiTestThread.Check(
        check_FocusCallbacksCoverUnavailableRemovalAndReentry
    )

    private func check_FocusCallbacksCoverUnavailableRemovalAndReentry() bool {
        let staleTextFocus = FocusManager()
        let textFocus = FocusManager()
        let failingTextFocus = FocusManager()
        let events = List[string]()
        let cell = InputKeyboardFocusLifecycleCell{Events: events}
        let driver = InputFixtureDriver(cell, 100, 30)
        driver.Press(10.0F, 10.0F)
        cell.Disable()
        driver.Update()
        driver.Key(Key.A, KeyModifiers{})
        cell.Enable()
        driver.Update()
        driver.Press(10.0F, 10.0F)
        cell.Hide()
        driver.Update()
        cell.Enable()
        driver.Update()
        driver.Press(10.0F, 10.0F)
        cell.Remove()
        driver.Update()
        let expected = []string{
            "focus:leaf",
            "focus:root",
            "blur:leaf",
            "blur:root",
            "focus:leaf",
            "focus:root",
            "blur:leaf",
            "blur:root",
            "focus:leaf",
            "focus:root",
            "blur:leaf",
            "blur:root",
        }
        if events.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }

        let resolver = Resolver{}
        let staleEvents = List[string]()
        var stale FocusEvent
        let staleRoot = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .OnFocus: (e FocusEvent) -> {
                    staleEvents.Add("root")
                },
                Container{
                    Key: "a",
                    Focusable: true,
                    OnFocus: (e FocusEvent) -> {
                        stale = e
                    }
                },
                Container{
                    Key: "b",
                    Focusable: true,
                    OnFocus: (e FocusEvent) -> {
                        staleEvents.Add("b")
                    }
                },
            }
        )
        let staleText = TextInput(staleTextFocus)
        staleTextFocus.SetFocus(resolver, staleRoot.Children[0])
        stale.StopPropagation()
        staleTextFocus.SetFocus(resolver, staleRoot.Children[1])
        if staleEvents.Count != 3 || staleEvents[1] != "b" || staleEvents[2] != "root" {
            return false
        }

        let text = TextInput(textFocus)
        var second Node?
        let reentrant = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                Container{
                    Key: "a",
                    Focusable: true,
                    OnBlur: (e FocusEvent) -> {
                        if let target = second {
                            textFocus.SetFocus(resolver, target)
                        }
                    }
                },
                Container{Key: "b", Focusable: true},
                Container{Key: "c", Focusable: true}
            }
        )
        let first = reentrant.Children[0]
        second = reentrant.Children[1]
        let third = reentrant.Children[2]
        textFocus.SetFocus(resolver, first)
        textFocus.SetFocus(resolver, third)
        if first.Focused || !second.Focused || third.Focused {
            return false
        }

        let failing = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                Container{
                    Key: "a",
                    Focusable: true,
                    OnBlur: (e FocusEvent) -> {
                        throw InvalidOperationException("blur")
                    }
                },
                Container{Key: "b", Focusable: true}
            }
        )
        let failingText = TextInput(failingTextFocus)
        failingTextFocus.SetFocus(resolver, failing.Children[0])
        var threw = false
        try {
            failingTextFocus.SetFocus(resolver, failing.Children[1])
        } catch (e Exception) {
            threw = true
        }
        return threw && !failing.Children[0].Focused && failing.Children[1].Focused
    }

    private func sameRect(a Rect, b Rect) bool -> a.X == b.X && a.Y == b.Y && a.W == b.W && a.H == b.H

    private func findByKey(n Node, key string) Node? {
        if n.Key == key {
            return n
        }
        for child in n.Children {
            if let found = findByKey(child, key) {
                return found
            }
        }
        return nil
    }

    @Fact
    public func PointerDragCaptureCoordinatesAndHitContract() -> UiTestThread.Check(
        check_PointerDragCaptureCoordinatesAndHitContract
    )

    private func check_PointerDragCaptureCoordinatesAndHitContract() bool {
        let events = List[PointerDragEvent]()
        let hits = List[bool]()
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                Button{
                    Width: 50,
                    Height: 40,
                    OnPointerDrag: (e PointerDragEvent) -> {
                        events.Add(e)
                        hits.Add(e.IsOverTarget)
                    }
                },
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        let input = InputCoordinator()
        input.QueuePointerMove(10.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        if events.Count != 0 {
            return false
        }
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(75.0F, 10.0F)
        input.QueuePointerMove(78.0F, 10.0F)
        input.QueuePointerRelease(80.0F, 10.0F)
        input.QueuePointerCancel(0, PointerDevice.Mouse)
        input.Drain(root, resolver, 0.0, nil)
        return events.Count == 3 && events[0].Phase == GesturePhase.Started
        && events[1].Phase == GesturePhase.Changed && events[2].Phase == GesturePhase.Completed
        && events[1].Position.X == 78.0 && events[1].Translation.X == 68.0
        && events[1].Delta.X == 3.0 && events[2].Delta.X == 2.0
        && !hits[0] && !hits[1] && !hits[2]
    }

    @Fact
    public func PointerDragUsesTrackedCallbackRebuildContract() -> UiTestThread.Check(
        check_PointerDragUsesTrackedCallbackRebuildContract
    )

    private func check_PointerDragUsesTrackedCallbackRebuildContract() bool {
        InputTrackedDragBuilds.Count = 0
        let driver = InputFixtureDriver(InputTrackedDragCell{}, 100, 100)
        try {
            let initial = InputTrackedDragBuilds.Count
            driver.Input.QueuePointerMove(20.0F, 20.0F)
            driver.Input.QueuePointerPress(20.0F, 20.0F)
            driver.Input.QueuePointerMove(25.0F, 20.0F)
            driver.Drain()
            if InputTrackedDragBuilds.Count != initial {
                return false
            }
            driver.Input.QueuePointerMove(35.0F, 20.0F)
            driver.Drain()
            if InputTrackedDragBuilds.Count != initial + 1 || driver.Window.Tree?.Children[0].Content != "1" {
                return false
            }
            driver.Input.QueuePointerMove(40.0F, 20.0F)
            driver.Input.QueuePointerCancel(0, PointerDevice.Mouse)
            driver.Drain()
            if InputTrackedDragBuilds.Count != initial + 1 {
                return false
            }
            driver.Input.QueuePointerPress(20.0F, 20.0F)
            driver.Input.QueuePointerRelease(20.0F, 20.0F)
            driver.Drain()
            return InputTrackedDragBuilds.Count == initial + 1
        } finally {
            driver.Window.Close()
        }
    }

    @Fact
    public func PointerDragTouchScrollArbitrationContract() -> UiTestThread.Check(
        check_PointerDragTouchScrollArbitrationContract
    )

    private func check_PointerDragTouchScrollArbitrationContract() bool {
        for threshold in[]float64{0.0, 8.0} {
            for horizontal in[]bool{false, true} {
                let events = List[PointerDragEvent]()
                let resolver = Resolver{}
                let root = Reconciler{Res: resolver}.Mount(
                    Container{
                        Width: 200,
                        Height: 100,
                        OverflowY: Overflow.Scroll,
                        Container{
                            Width: 200,
                            Height: 80,
                            FlexShrink: 0,
                            OnPointerDrag: (e PointerDragEvent) -> events.Add(e),
                            PointerDragThreshold: threshold,
                            PointerDragAxis: LayoutAxis.Horizontal
                        },
                        Container{Width: 200, Height: 300, FlexShrink: 0},
                    }
                )
                Layout().Calculate(root, 200.0F, 100.0F)
                let input = InputCoordinator()
                input.QueuePointerPress(101, PointerDevice.Touch, 25.0F, 60.0F, PointerButton.Primary, KeyModifiers{})
                input.QueuePointerMove(101, PointerDevice.Touch, 25.0F, 60.0F, KeyModifiers{})
                input.Drain(root, resolver, 0.0, nil)
                if events.Count != 0 || root.ScrollY != 0.0F {
                    return false
                }
                if !horizontal || threshold > 0.0 {
                    input.QueuePointerMove(
                        101,
                        PointerDevice.Touch,
                        horizontal ? 31.0F : 25.0F,
                        horizontal ? 60.0F : 54.0F,
                        KeyModifiers{}
                    )
                    input.Drain(root, resolver, 0.0, nil)
                    if events.Count != 0 || root.ScrollY != 0.0F {
                        return false
                    }
                }
                input.QueuePointerMove(
                    101,
                    PointerDevice.Touch,
                    horizontal ? 235.0F : 25.0F,
                    horizontal ? 60.0F : 20.0F,
                    KeyModifiers{}
                )
                input.QueuePointerMove(101, PointerDevice.Touch, 235.0F, 20.0F, KeyModifiers{})
                input.QueuePointerRelease(
                    101,
                    PointerDevice.Touch,
                    235.0F,
                    20.0F,
                    PointerButton.Primary,
                    KeyModifiers{}
                )
                input.Drain(root, resolver, 0.0, nil)
                if horizontal {
                    if root.ScrollY != 0.0F || events.Count != 3
                    || events[0].Phase != GesturePhase.Started || events[1].Phase != GesturePhase.Changed
                    || events[2].Phase != GesturePhase.Completed {
                        return false
                    }
                } else if events.Count != 0 || root.ScrollY != 40.0F {
                    return false
                }
            }
        }
        return true
    }

    @Fact
    public func PointerDragMouseRetainsPressRouteBeforeThresholdContract() -> UiTestThread.Check(
        check_PointerDragMouseRetainsPressRouteBeforeThresholdContract
    )

    private func check_PointerDragMouseRetainsPressRouteBeforeThresholdContract() bool {
        let events = List[PointerDragEvent]()
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                OverflowY: Overflow.Scroll,
                Container{
                    Width: 200,
                    Height: 80,
                    FlexShrink: 0,
                    OnPointerDrag: (e PointerDragEvent) -> events.Add(e),
                    PointerDragThreshold: 8,
                    PointerDragAxis: LayoutAxis.Horizontal
                },
                Container{Width: 200, Height: 300, FlexShrink: 0},
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        let input = InputCoordinator()
        input.QueuePointerPress(25.0F, 60.0F)
        input.QueuePointerMove(25.0F, 20.0F)
        input.Drain(root, resolver, 0.0, nil)
        if events.Count != 0 || root.ScrollY != 0.0F {
            return false
        }
        input.QueuePointerMove(235.0F, 20.0F)
        input.QueuePointerRelease(235.0F, 20.0F)
        input.Drain(root, resolver, 0.0, nil)
        return root.ScrollY == 0.0F && events.Count == 2
        && events[0].Phase == GesturePhase.Started && events[1].Phase == GesturePhase.Completed
    }

    @Fact
    public func PointerDragCancelUsesNewestCallbackContract() -> UiTestThread.Check(
        check_PointerDragCancelUsesNewestCallbackContract
    )

    private func check_PointerDragCancelUsesNewestCallbackContract() bool {
        var calls int32
        let declaration = (increment int32) -> Container{
            Width: 50,
            Height: 40,
            OnPointerDrag: (e PointerDragEvent) -> {
                if e.Phase == GesturePhase.Canceled {
                    calls += increment
                }
            },
        }
        let resolver = Resolver{}
        let root = Reconciler{Res: resolver}.Mount(declaration(1))
        Layout().Calculate(root, 50.0F, 40.0F)
        let input = InputCoordinator()
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(15.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        let replacement = Reconciler{Res: resolver}
        replacement.Diff(root, declaration(10))
        if (int32(replacement.Effects) & int32(ReconcileEffects.Input)) != 0 {
            return false
        }
        input.AfterTreeUpdated(root, resolver, false)
        input.QueuePointerCancel(0, PointerDevice.Mouse)
        input.Drain(root, resolver, 0.0, nil)
        return calls == 10
    }
}

internal class InputTrackedDragBuilds {
    shared {
        internal var Count int32
    }
}

internal class InputTrackedDragCell : Cell {
    private let value FixtureBox[int32] = FixtureBox[int32](0)

    protected override func Build() Blob {
        InputTrackedDragBuilds.Count++
        return Button{Width: 80, Height: 40, OnPointerDrag: Drag, Text{Content: value.Value.ToString()}}
    }

    private func Drag(e PointerDragEvent) {
        if e.Phase == GesturePhase.Changed && e.Translation.X >= 10.0 && value.Value == 0 {
            value.Value = 1
        } else {
            SkipRebuild()
        }
    }
}

internal class InputActivityCell : Cell {
    internal let ScopeHandle ElementHandle = ElementHandle{}
    internal var Builds int32

    protected override func Build() Blob {
        Builds++
        return Container(){
            .Width: 100,
            .Height: 100,
            Container{Handle: ScopeHandle, Width: 50, Height: 100, Focusable: true},
        }
    }
}

internal class InputFixtureDriver {
    internal var Window Window
    internal var Input InputCoordinator
    internal var Resolver Resolver
    internal var Time float64

    init(root Cell, width int32, height int32) {
        Window = Window{Size: LayoutSize(width, height), Root: root}
        Input = Window.InputForTest
        Resolver = Window.ResolverForTest
        Window.UpdateTree()
        Input.AfterTreeUpdated(Window.Tree, Resolver, true)
    }

    internal func Update() {
        Window.UpdateTree()
        Input.AfterTreeUpdated(Window.Tree, Resolver, true)
    }

    internal func Drain() {
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
        Update()
    }

    internal func Move(x float32, y float32) {
        Input.QueuePointerMove(x, y)
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
    }

    internal func Press(x float32, y float32) {
        Input.QueuePointerPress(x, y)
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
    }

    internal func Release(x float32, y float32) {
        Input.QueuePointerRelease(x, y)
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
    }

    internal func PointerDown(x float32, y float32, button PointerButton) {
        Input.QueuePointerPress(x, y, button, KeyModifiers{})
    }

    internal func PointerUp(x float32, y float32, button PointerButton) {
        Input.QueuePointerRelease(x, y, button, KeyModifiers{})
    }

    internal func FocusLost() {
        Input.FocusLost(Window.Tree, Resolver)
    }

    internal func Wheel(x float32, y float32, dx float32, dy float32) {
        Input.QueuePointerWheel(x, y, dx, dy)
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
    }

    internal func Key(key Key, shift bool, ctrl bool) -> Key(key, KeyModifiers.FromFlags(false, shift, ctrl, false))

    internal func Key(key Key, modifiers KeyModifiers) {
        Input.QueueKeyPress(key, modifiers)
        Input.QueueKeyRelease(key, modifiers)
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
    }

    internal func Char(value string) {
        Input.QueueText(value)
        Input.Drain(Window.Tree, Resolver, Time, Window.KeyPressedCallbacksForTest)
    }

    internal func Step(dt float64) {
        Time = Time + dt
        Window.UpdateTree(dt)
        Input.RefreshHover(Window.Tree, Resolver)
        Input.AfterTreeUpdated(Window.Tree, Resolver, true)
    }
}

internal class InputRestoreFocusCell : Cell {
    internal let ScopeHandle ElementHandle = ElementHandle()

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 140.0,
        TextEntry{Key: "first", AutoFocus: true, Value: "alpha", Height: 30.0},
        TextEntry{Key: "second", Value: "bravo", Height: 30.0},
        Container(){
            .Key: "scope-root",
            .Handle: ScopeHandle,
            .Focusable: true,
            .Height: 40.0,
            TextEntry{Key: "scoped", AutoFocus: true, Value: "charlie", Height: 30.0},
        },
    }
}

internal class InputHoverReplacementCell : Cell {
    private var count int32

    internal func Increment() {
        count++
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 200.0,
        Container{Key: "hover-$count", Width: 50.0, Height: 50.0, HoverStyle: Style{Opacity: 0.5},},
    }
}

internal class InputHoverHidesCell : Cell {
    internal var Clicks int32

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 200.0,
        Container{
            Width: 50.0,
            Height: 50.0,
            HoverStyle: Style{Display: Display.None},
            OnClick: func () {
                Clicks++
            },
        },
    }
}

internal class InputFocusReplacementCell : Cell {
    private var count int32

    internal func Increment() {
        count++
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 200.0,
        Container{Key: "focus-$count", Width: 50.0, Height: 50.0, Focusable: true,},
    }
}

internal class InputEntryReplacementCell : Cell {
    private var count int32

    internal func Increment() {
        count++
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 300.0,
        .Height: 100.0,
        TextEntry{Key: "entry-$count", Value: "abcdef", Width: 200.0, Height: 30.0, FontSize: 16.0,},
    }
}

internal class InputEntryCell : Cell {
    internal var value string
    internal var writeBack bool
    internal var controlled bool
    internal var readOnly bool
    internal var changed string
    internal var submitted string

    init() {
        value = ""
        changed = ""
        submitted = ""
    }

    protected override func Build() Blob -> Container(){
        .Width: 300.0,
        .Height: 100.0,
        TextEntry{
            Key: "entry",
            Value: controlled ? value : nil,
            DefaultValue: controlled ? nil : value,
            ReadOnly: readOnly,
            Placeholder: "hint",
            Width: 200.0,
            Height: 30.0,
            FontSize: 16.0,
            LineHeight: 1.5,
            Color: Color.White,
            OnChange: (next string) -> {
                changed = next
                if writeBack {
                    value = next
                }
            },
            OnSubmit: (next string) -> {
                submitted = next
            },
        },
    }
}

internal class InputButtonCell : Cell {
    internal var enterClicks int32
    internal var spaceClicks int32
    internal var genericClicks int32
    internal var HideSpace bool

    init() { }

    protected override func Build() Blob -> Container(){
        .Width: 300.0,
        .Height: 100.0,
        .FlexDirection: FlexDirection.Row,
        Button(){
            .Key: "enter",
            .Width: 100.0,
            .Height: 30.0,
            .ActiveStyle: Style{Opacity: 0.5},
            .OnClick: func () {
                enterClicks++
            },
            Text{Content: "Enter"},
        },
        Button(){
            .Key: "space",
            .Width: 100.0,
            .Height: 30.0,
            .Visibility: HideSpace ? Visibility.Hidden : Visibility.Visible,
            .ActiveStyle: Style{Opacity: 0.5},
            .OnClick: func () {
                spaceClicks++
            },
            Text{Content: "Space"},
        },
        Container{
            Key: "generic",
            Width: 100.0,
            Height: 30.0,
            Focusable: true,
            OnClick: func () {
                genericClicks++
            },
        },
    }
}

internal class InputPointerLifecycleCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    internal var Clicks int32
    internal var Stale PointerEvent?

    protected override func Build() Blob -> Container(){
        .Width: 100.0,
        .Height: 100.0,
        .OnClick: () -> {
            Clicks++
        },
        .OnPointerDown: (e PointerEvent) -> {
            pointerRecord("down", "root", e)
            if e.Button == PointerButton.Primary {
                e.PreventDefault()
            }
        },
        .OnPointerMove: (e PointerEvent) -> {
            pointerRecord("move", "root", e)
        },
        .OnPointerUp: (e PointerEvent) -> {
            pointerRecord("up", "root", e)
            if e.Button == PointerButton.Primary {
                e.PreventDefault()
            }
        },
        Container(){
            .Position: PositionType.Absolute,
            .Left: 10,
            .Top: 10,
            .Width: 80,
            .Height: 80,
            .OnPointerDown: (e PointerEvent) -> {
                pointerRecord("down", "mid", e)
            },
            .OnPointerMove: (e PointerEvent) -> {
                pointerRecord("move", "mid", e)
            },
            .OnPointerUp: (e PointerEvent) -> {
                pointerRecord("up", "mid", e)
            },
            Container{
                Position: PositionType.Absolute,
                Left: 5,
                Top: 7,
                Width: 60,
                Height: 60,
                OnPointerDown: (e PointerEvent) -> {
                    pointerRecord("down", "leaf", e)
                    if e.Button == PointerButton.Primary {
                        Stale = e
                    }
                    if e.Button == PointerButton.Middle {
                        if let stale = Stale {
                            stale.StopPropagation()
                        }
                    }
                    if e.Button == PointerButton.Secondary {
                        e.StopPropagation()
                    }
                },
                OnPointerMove: (e PointerEvent) -> {
                    pointerRecord("move", "leaf", e)
                },
                OnPointerUp: (e PointerEvent) -> {
                    pointerRecord("up", "leaf", e)
                },
            },
        },
    }

    private func pointerRecord(phase string, name string, e PointerEvent) {
        let modifiers = (e.Modifiers.HasAlt ? "1" : "0") + (e.Modifiers.HasShift ? "1" : "0")
        + (e.Modifiers.HasCtrl ? "1" : "0") + (e.Modifiers.HasSuper ? "1" : "0")
        Events.Add(
            phase + ":" + name + ":" + int32(e.Button).ToString()
            + ":" + int32(e.Buttons).ToString() + ":" + e.Position.X.ToString()
            + ":" + e.Position.Y.ToString() + ":" + e.WindowPosition.X.ToString()
            + ":" + e.WindowPosition.Y.ToString() + ":" + e.Delta.X.ToString()
            + ":" + e.Delta.Y.ToString() + ":" + modifiers
        )
    }
}

internal class InputPointerCaptureCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    internal var ReleaseOnCapturedMove bool

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        .FlexDirection: FlexDirection.Row,
        .OnPointerDown: (e PointerEvent) -> {
            Events.Add("down:root")
        },
        .OnPointerMove: (e PointerEvent) -> {
            Events.Add("move:root")
            e.ReleaseCapture()
        },
        .OnPointerUp: (e PointerEvent) -> {
            Events.Add("up:root")
        },
        Container{
            Key: "child",
            Width: 100.0,
            Height: 100.0,
            Focusable: true,
            OnClick: () -> {
                Clicks++
            },
            OnPointerDown: (e PointerEvent) -> {
                Events.Add("down:child")
                if e.Button == PointerButton.Middle {
                    e.Capture()
                }
            },
            OnPointerMove: (e PointerEvent) -> {
                Events.Add("move:child")
                if ReleaseOnCapturedMove {
                    ReleaseOnCapturedMove = false
                    e.ReleaseCapture()
                }
            },
            OnPointerUp: (e PointerEvent) -> {
                Events.Add("up:child")
            },
        },
        Container{
            Key: "sibling",
            Width: 100.0,
            Height: 100.0,
            OnPointerDown: (e PointerEvent) -> {
                Events.Add("down:sibling")
            },
            OnPointerMove: (e PointerEvent) -> {
                Events.Add("move:sibling")
            },
            OnPointerUp: (e PointerEvent) -> {
                Events.Add("up:sibling")
            },
        },
    }

    internal var Clicks int32
}

internal class InputMultiPointerCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    internal var LeftClicks int32
    internal var RightClicks int32

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        .FlexDirection: FlexDirection.Row,
        .OnPointerDown: (e PointerEvent) -> {
            record("down", "root", e)
        },
        .OnPointerMove: (e PointerEvent) -> {
            record("move", "root", e)
        },
        .OnPointerUp: (e PointerEvent) -> {
            record("up", "root", e)
        },
        .OnPointerCancel: (e PointerEvent) -> {
            record("cancel", "root", e)
        },
        Container{
            Key: "left",
            Width: 100.0,
            Height: 100.0,
            Focusable: true,
            OnClick: () -> {
                LeftClicks++
            },
            OnPointerDown: (e PointerEvent) -> {
                record("down", "left", e)
                e.Capture()
            },
            OnPointerMove: (e PointerEvent) -> {
                record("move", "left", e)
            },
            OnPointerUp: (e PointerEvent) -> {
                record("up", "left", e)
            },
            OnPointerCancel: (e PointerEvent) -> {
                record("cancel", "left", e)
            },
        },
        Container{
            Key: "right",
            Width: 100.0,
            Height: 100.0,
            Focusable: true,
            OnClick: () -> {
                RightClicks++
            },
            OnPointerDown: (e PointerEvent) -> {
                record("down", "right", e)
                e.Capture()
            },
            OnPointerMove: (e PointerEvent) -> {
                record("move", "right", e)
            },
            OnPointerUp: (e PointerEvent) -> {
                record("up", "right", e)
            },
            OnPointerCancel: (e PointerEvent) -> {
                record("cancel", "right", e)
            },
        },
    }

    private func record(phase string, target string, e PointerEvent) {
        Events.Add(phase + ":" + target + ":" + e.PointerId.ToString() + ":" + e.Device.ToString())
    }
}

internal class InputPenHoverCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }

    protected override func Build() Blob -> Container{
        Width: 100.0,
        Height: 100.0,
        OnPointerMove: (e PointerEvent) -> {
            Events.Add(
                e.PointerId.ToString() + ":" + e.Device.ToString() + ":"
                + e.Delta.X.ToString() + ":" + e.Delta.Y.ToString() + ":"
                + int32(e.Buttons).ToString()
            )
        },
    }
}

internal class InputPointerPressureCell : Cell {
    internal prop Events List[PointerEvent] {
        get;
        init;
    }

    protected override func Build() Blob -> Container{
        Width: 100.0,
        Height: 100.0,
        OnPointerDown: (e PointerEvent) -> {
            Events.Add(e)
        },
        OnPointerMove: (e PointerEvent) -> {
            Events.Add(e)
        },
        OnPointerUp: (e PointerEvent) -> {
            Events.Add(e)
        },
    }
}

internal class InputPointerHoverLifecycleCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    internal var Cause int32
    internal var ThrowOnEnter bool

    protected override func Build() Blob {
        let root = Container{
            Key: "root",
            Width: 200.0,
            Height: 100.0,
            OnPointerEnter: (e PointerEvent) -> {
                Events.Add("enter:root")
            },
            OnPointerLeave: (e PointerEvent) -> {
                Events.Add("leave:root")
            },
        }
        if Cause != 1 {
            root.Children.Add(
                Container(){
                    .Key: "ancestor",
                    .Position: PositionType.Absolute,
                    .Width: 100.0,
                    .Height: 100.0,
                    .Disabled: Cause == 2,
                    .Visibility: Cause == 3 ? Visibility.Hidden : Visibility.Visible,
                    .OnPointerEnter: (e PointerEvent) -> {
                        Events.Add("enter:ancestor")
                    },
                    .OnPointerLeave: (e PointerEvent) -> {
                        Events.Add("leave:ancestor")
                    },
                    Container{
                        Key: "leaf",
                        Position: PositionType.Absolute,
                        Left: 10.0,
                        Top: 10.0,
                        Width: 40.0,
                        Height: 40.0,
                        OnPointerEnter: (e PointerEvent) -> {
                            Events.Add("enter:leaf")
                            if ThrowOnEnter {
                                throw InvalidOperationException("hover enter")
                            }
                        },
                        OnPointerLeave: (e PointerEvent) -> {
                            Events.Add("leave:leaf")
                        },
                    },
                }
            )
        }
        root.Children.Add(
            Container{
                Key: "sibling",
                Position: PositionType.Absolute,
                Left: 100.0,
                Width: 100.0,
                Height: 100.0,
                OnPointerEnter: (e PointerEvent) -> {
                    Events.Add("enter:sibling")
                },
                OnPointerLeave: (e PointerEvent) -> {
                    Events.Add("leave:sibling")
                },
            }
        )
        return root
    }
}

internal class InputPointerCancelCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    internal var Clicks int32
    internal var Cause int32
    internal prop ThrowOnCancel bool {
        get;
        init;
    }
    internal prop ThrowOnUp bool {
        get;
        init;
    }

    protected override func Build() Blob {
        let root = Container{
            Key: "root",
            Width: 100.0,
            Height: 100.0,
            OnPointerDown: (e PointerEvent) -> {
                record("down", "root", e)
            },
            OnPointerUp: (e PointerEvent) -> {
                record("up", "root", e)
                if ThrowOnUp {
                    throw InvalidOperationException("up")
                }
            },
            OnPointerCancel: (e PointerEvent) -> {
                record("cancel", "root", e)
                if ThrowOnCancel {
                    throw InvalidOperationException("cancel")
                }
                e.Capture()
                e.PreventDefault()
                e.StopPropagation()
            },
        }
        if Cause != 1 {
            root.Children.Add(
                Container{
                    Key: "capture",
                    Position: PositionType.Absolute,
                    Left: 10,
                    Top: 10,
                    Width: 50.0,
                    Height: 50.0,
                    Disabled: Cause == 2,
                    Display: Cause == 3 ? Display.None : Display.Flex,
                    Visibility: Cause == 4 ? Visibility.Hidden : Visibility.Visible,
                    Transform: Cause == 5 ? Transform{Scale: 0} : Transform{},
                    OnClick: () -> {
                        Clicks++
                    },
                    OnPointerDown: (e PointerEvent) -> {
                        record("down", "child", e)
                        e.Capture()
                    },
                    OnPointerUp: (e PointerEvent) -> {
                        record("up", "child", e)
                        if ThrowOnUp {
                            throw InvalidOperationException("up")
                        }
                    },
                    OnPointerCancel: (e PointerEvent) -> {
                        record("cancel", "child", e)
                    },
                }
            )
        }
        return root
    }

    private func record(phase string, target string, e PointerEvent) {
        let modifiers = (e.Modifiers.HasAlt ? "1" : "0") + (e.Modifiers.HasShift ? "1" : "0")
        + (e.Modifiers.HasCtrl ? "1" : "0") + (e.Modifiers.HasSuper ? "1" : "0")
        Events.Add(
            phase + ":" + target + ":" + int32(e.Button).ToString()
            + ":" + int32(e.Buttons).ToString() + ":" + e.Position.X.ToString()
            + ":" + e.Position.Y.ToString() + ":" + e.WindowPosition.X.ToString()
            + ":" + e.WindowPosition.Y.ToString() + ":" + e.Delta.X.ToString()
            + ":" + e.Delta.Y.ToString() + ":" + modifiers
        )
    }
}

internal class InputDisabledCell : Cell {
    internal var ButtonClicks int32
    internal var GroupClicks int32
    internal var EnabledClicks int32

    protected override func Build() Blob -> Container(){
        .Width: 400.0,
        .Height: 100.0,
        .FlexDirection: FlexDirection.Row,
        Button(){
            .Key: "button",
            .Width: 100.0,
            .Height: 30.0,
            .Disabled: true,
            .DisabledStyle: Style{Opacity: 0.5},
            .HoverStyle: Style{Opacity: 0.8},
            .ActiveStyle: Style{Opacity: 0.6},
            .OnClick: func () {
                ButtonClicks++
            },
            Text{Content: "Disabled"},
        },
        TextEntry{Key: "entry", Width: 100.0, Height: 30.0, Disabled: true,},
        Container(){
            .Key: "group",
            .Width: 100.0,
            .Height: 30.0,
            .Disabled: true,
            Button(){
                .Width: 100.0,
                .Height: 30.0,
                .OnClick: func () {
                    GroupClicks++
                },
                Text{Content: "Group"},
            },
        },
        Button(){
            .Key: "enabled",
            .Width: 100.0,
            .Height: 30.0,
            .OnClick: func () {
                EnabledClicks++
            },
            Text{Content: "Enabled"},
        },
    }
}

internal class InputDisableFocusedEntryCell : Cell {
    internal var Off bool

    init() { }

    internal func Disable() {
        Off = true
        Rebuild()
    }

    protected override func Build() Blob -> TextEntry{Value: "hello", Width: 200.0, Height: 30.0, Disabled: Off,}
}

internal class InputKeyboardFocusLifecycleCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    private var mode int32

    internal func Disable() {
        mode = 1
        Rebuild()
    }

    internal func Hide() {
        mode = 2
        Rebuild()
    }

    internal func Remove() {
        mode = 3
        Rebuild()
    }

    internal func Enable() {
        mode = 0
        Rebuild()
    }

    protected override func Build() Blob {
        if mode == 3 {
            return Container{
                Width: 100,
                Height: 30,
                OnFocus: (e FocusEvent) -> {
                    Events.Add("focus:root")
                },
                OnBlur: (e FocusEvent) -> {
                    Events.Add("blur:root")
                },
            }
        }
        return Container(){
            .Width: 100,
            .Height: 30,
            .OnFocus: (e FocusEvent) -> {
                Events.Add("focus:root")
            },
            .OnBlur: (e FocusEvent) -> {
                Events.Add("blur:root")
            },
            Container{
                Key: "leaf",
                Width: 100,
                Height: 30,
                Focusable: true,
                Disabled: mode == 1,
                Visibility: mode == 2 ? Visibility.Hidden : Visibility.Visible,
                OnFocus: (e FocusEvent) -> {
                    Events.Add("focus:leaf")
                },
                OnBlur: (e FocusEvent) -> {
                    Events.Add("blur:leaf")
                },
            },
        }
    }
}

internal class InputNestedScrollCell : Cell {
    internal prop InnerFits bool {
        get;
        init;
    }

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 200.0,
        .Overflow: Overflow.Scroll,
        Container(){
            .Key: "inner",
            .Width: 200.0,
            .Height: 100.0,
            .FlexShrink: 0.0,
            .Overflow: Overflow.Scroll,
            Container{Height: InnerFits ? 80.0 : 300.0},
        },
        Container{Key: "tail", Height: 300.0},
    }
}

internal class InputRoutedCallbackCell : Cell {
    internal var Calls int32

    protected override func Build() Blob -> Container{
        Width: 100,
        Height: 30,
        Focusable: true,
        OnKeyDown: (e KeyEvent) -> {
            Calls++
            return false
        },
    }
}

internal class InputSyntheticRepeatCell : Cell {
    internal var Presses int32
    internal var FocusCalls int32
    internal var BlurCalls int32

    protected override func Build() Blob -> Container{
        Width: 100,
        Height: 30,
        Focusable: true,
        AutoFocus: true,
        OnKeyDown: (e KeyEvent) -> {
            if e.Is(Key.Down, KeyModifiers.None, true) {
                Presses++
                return true
            }
            return false
        },
        OnFocus: (e FocusEvent) -> {
            FocusCalls++
        },
        OnBlur: (e FocusEvent) -> {
            BlurCalls++
        },
    }
}

internal class InputGenericTextCallbackCell : Cell {
    internal var Calls int32

    protected override func Build() Blob -> Container{
        Width: 100,
        Height: 30,
        Focusable: true,
        Ime: TextIme{
            OnInput: (value string) -> {
                Calls++
            },
        },
    }
}

internal class InputWheelCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }
    internal prop PreventDefault bool {
        get;
        init;
    }
    internal prop StopPropagation bool {
        get;
        init;
    }
    internal var CaptureMoves int32
    internal var FirstClicks int32
    internal var SecondClicks int32

    protected override func Build() Blob {
        let item = Container{
            Key: "item",
            Width: 100.0,
            Height: 100.0,
            OnClick: () -> {
                FirstClicks++
            },
            OnWheel: (e WheelEvent) -> {
                record("item", e)
                if PreventDefault {
                    e.PreventDefault()
                }
                if StopPropagation {
                    e.StopPropagation()
                }
            },
        }
        let scroll = Container(){
            .Key: "scroll",
            .Width: 100.0,
            .Height: 100.0,
            .FlexShrink: 0.0,
            .Overflow: Overflow.Scroll,
            .OnWheel: (e WheelEvent) -> {
                record("scroll", e)
            },
            item,
            Container{
                Key: "next",
                Width: 100.0,
                Height: 100.0,
                OnClick: () -> {
                    SecondClicks++
                },
            },
        }
        return Container(){
            .Width: 200.0,
            .Height: 100.0,
            .FlexDirection: FlexDirection.Row,
            Container{
                Key: "capture",
                Width: 100.0,
                Height: 100.0,
                FlexShrink: 0.0,
                OnPointerDown: (e PointerEvent) -> {
                    e.Capture()
                },
                OnPointerMove: (e PointerEvent) -> {
                    CaptureMoves++
                },
                OnWheel: (e WheelEvent) -> {
                    Events.Add("capture")
                },
            },
            scroll,
        }
    }

    private func record(name string, e WheelEvent) {
        Events.Add(
            name + ":" + e.Position.X.ToString() + ":" + e.Position.Y.ToString()
            + ":" + e.Delta.X.ToString() + ":" + e.Delta.Y.ToString()
            + ":" + (e.Modifiers.HasCtrl ? "1" : "0")
        )
    }
}

internal class InputDisabledWheelCell : Cell {
    internal let ScopeHandle ElementHandle = ElementHandle{}
    internal var RowWheels int32
    internal var ScopeWheels int32
    internal var OuterWheels int32
    internal var DisableScopeOnWheel bool

    protected override func Build() Blob -> Container(){
        .Key: "outer",
        .Width: 100.0,
        .Height: 100.0,
        .Overflow: Overflow.Scroll,
        .OnWheel: (e WheelEvent) -> {
            OuterWheels++
        },
        Container(){
            .Key: "scope",
            .Handle: ScopeHandle,
            .Width: 100.0,
            .Height: 100.0,
            .FlexShrink: 0.0,
            .Focusable: true,
            .Overflow: Overflow.Scroll,
            .OnWheel: (e WheelEvent) -> {
                ScopeWheels++
                if DisableScopeOnWheel {
                    if let node = ScopeHandle.AttachedNode() {
                        node.Disabled = true
                    }
                }
            },
            Container{
                Key: "row",
                Width: 100.0,
                Height: 100.0,
                FlexShrink: 0.0,
                Disabled: true,
                OnWheel: (e WheelEvent) -> {
                    RowWheels++
                },
            },
            Container{Key: "inner-fill", Width: 100.0, Height: 100.0, FlexShrink: 0.0},
        },
        Container{Key: "outer-fill", Width: 100.0, Height: 100.0, FlexShrink: 0.0},
    }
}

internal class InputScrollStateCell : Cell {
    private var rows int32

    init() {
        rows = 3
    }

    internal func Grow() {
        rows++
        Rebuild()
    }

    protected override func Build() Blob {
        let list = Container{Key: "list", Width: 100.0, Height: 100.0, Overflow: Overflow.Scroll,}
        for i in 0 ... rows {
            list.Children.Add(Container{Key: "row$i", Height: 60.0})
        }
        return Container(){.Width: 100.0, .Height: 100.0, list,}
    }
}

internal class InputAxisScrollCell : Cell {
    private var hiddenX bool

    init() { }

    internal func HideX() {
        hiddenX = true
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 100.0,
        .Height: 100.0,
        .OverflowX: hiddenX ? Overflow.Hidden : Overflow.Scroll,
        .OverflowY: Overflow.Hidden,
        Container{Width: 300.0, Height: 300.0, FlexShrink: 0.0},
    }
}

internal class NonmodalOutsideFocusCell : Cell {
    internal let Outside ElementHandle = ElementHandle{}
    internal let ScopeRoot ElementHandle = ElementHandle{}
    internal let InsideButton ElementHandle = ElementHandle{}
    internal let ModalRoot ElementHandle = ElementHandle{}
    internal let ModalButton ElementHandle = ElementHandle{}
    private var count int32
    private var outsideDisabled bool

    internal func Bump() {
        count++
        Rebuild()
    }

    internal func DisableOutside() {
        outsideDisabled = true
        Rebuild()
    }

    internal func EnableOutside() {
        outsideDisabled = false
        Rebuild()
    }

    protected override func Build() Blob -> Container(){
        .Width: 360,
        .Height: 200,
        TextEntry{Handle: Outside, Width: 300, Height: 32, Disabled: outsideDisabled},
        Container(){
            .Handle: ScopeRoot,
            .Focusable: true,
            .Width: 300,
            .Height: 80,
            Button(){.Handle: InsideButton, .Width: 120, .Height: 32, Text{Content: "Inside $count"}},
        },
        Container(){
            .Handle: ModalRoot,
            .Focusable: true,
            .Width: 300,
            .Height: 80,
            Button(){.Handle: ModalButton, .Width: 120, .Height: 32, Text{Content: "Modal"}},
        },
    }
}
