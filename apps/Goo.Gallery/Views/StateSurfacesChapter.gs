package GooGallery

import Goo
import System
import System.Collections.Generic

internal data struct StateSurfacesChapter(Compact bool, Active bool) { }

class StateSurfacesChapterCell : Cell[StateSurfacesChapter] {
    shared {
        let MagnetShadows[]BoxShadow = []BoxShadow{
            BoxShadow{OffsetY: 7, Blur: 10, Spread: -2, Color: rgba(0, 0, 0, 115)},
            BoxShadow{OffsetY: 1, Blur: 2, Color: rgba(255, 255, 255, 100), Inset: true},
        }
        private let MagnetPalette[]Color = []Color{
            rgb(238, 72, 69),
            rgb(250, 196, 54),
            rgb(52, 143, 211),
            rgb(69, 178, 112),
            rgb(237, 120, 48),
            rgb(151, 91, 190),
        }
    }

    protected override func PropsChanged(previous StateSurfacesChapter) {
        Compact = Props.Compact
        setActiveState(Props.Active)
    }

    /// Gets or sets whether this chapter uses compact sizing.
    public var Compact bool
    internal prop Active bool {
        get -> active
        set {
            if setActiveState(value) {
                Rebuild()
            }
        }
    }

    private func setActiveState(value bool) bool {
        if active == value {
            return false
        }
        active = value
        if active {
            resumeAct(activeAct)
        } else {
            pauseAct(activeAct)
        }
        return true
    }

    private let phrase string = "State across surface"
    private let letters List[GallerySurfaceLetter] = List[GallerySurfaceLetter]()
    private let alphabet GalleryHandAlphabet = GalleryHandAlphabet()
    private let stageHandle ElementHandle = ElementHandle{}
    private let actProgress Anim[float64]
    private let restoreProgress Anim[float64]
    private let drawerProgress Anim[float64]
    private let inkProgress Anim[float64]
    private let cipherProgress Anim[float64]
    private let cipherSteps List[GalleryCipherStep] = List[GalleryCipherStep]()
    private let cipherTexts List[string] = List[string]()
    private var active bool
    private var activeAct int32
    private var restoring bool
    private var drawerDropping bool
    private var drawerRound int32
    private var inkStarted bool
    private var cipherStarted bool
    private var dragId int32 = -1
    private var dragOffset Point

    public init() {
        actProgress = Animate(1.0)
        restoreProgress = Animate(0.0)
        drawerProgress = Animate(0.0)
        inkProgress = Animate(0.0)
        cipherProgress = Animate(0.0)
        var id int32
        for si in 0 ... phrase.Length {
            let ch = phrase[si]
            if ch != ' ' {
                letters.Add(
                    GallerySurfaceLetter(
                        id,
                        si,
                        ch,
                        Point{
                            X: 0.08 + float64((id * 37 + 11) % 83) / 100.0,
                            Y: 0.57 + float64((id * 23 + 3) % 13) / 100.0,
                        },
                        -18.0 + float64((id * 31 + 7) % 37)
                    )
                )
                id++
            }
        }
        let perm = [18]int32{}
        for i in 0 ... 18 {
            perm[i] = (i * 7 + 5) % 18
        }
        let slotsOf = () -> {
            let s = [18]int32{}
            for slot in 0 ... 18 {
                s[perm[slot]] = slot
            }
            return s
        }
        let recText = () -> {
            var text = ""
            for slot in 0 ... 18 {
                text += letters[perm[slot]].Character.ToString()
                if slot == 4 || slot == 10 {
                    text += " "
                }
            }
            cipherTexts.Add(text)
        }
        recText()
        for src in 1 ... 18 {
            let movingId = perm[src]
            var dst = src
            while dst > 0 && perm[dst - 1] > movingId {
                dst--
            }
            if dst != src {
                let before = slotsOf()
                var slot = src
                while slot > dst {
                    perm[slot] = perm[slot - 1]
                    slot--
                }
                perm[dst] = movingId
                cipherSteps.Add(GalleryCipherStep(before, slotsOf(), movingId, src, dst))
                recText()
            }
        }
    }

    private func sourceX(i int32) float64 -> 0.08 + float64(i) * 0.84 / float64(phrase.Length - 1)

    private func cipherX(slot int32) float64 -> sourceX(slot < 5 ? slot : (slot < 11 ? slot + 1 : slot + 2))

    private func stagger(p float64, idx int32, spread float64) float64 ->
    Math.Clamp((p - float64(idx) * spread / float64(letters.Count - 1)) / (1.0 - spread), 0.0, 1.0)

    private func cipherTarget(l GallerySurfaceLetter) Point {
        if cipherSteps.Count == 0 {
            return Point{X: sourceX(l.SourceIndex), Y: 0.38}
        }
        let scaled = cipherProgress.Value * float64(cipherSteps.Count)
        let idx = Math.Min(int32(Math.Floor(scaled)), cipherSteps.Count - 1)
        let local = idx == cipherSteps.Count - 1 && scaled >= float64(cipherSteps.Count) ? 1.0 : scaled - float64(idx)
        let st = cipherSteps[idx]
        if l.Id == st.MovingId {
            let e = GalleryTheme.Smooth(local)
            return Point{
                X: GalleryTheme.Lerp(cipherX(st.FromSlot), cipherX(st.ToSlot), e),
                Y: 0.38 + Math.Sin(e * Math.PI) * 0.22,
            }
        }
        let e = GalleryTheme.Smooth(Math.Clamp((local - 0.28) / 0.44, 0.0, 1.0))
        return Point{X: GalleryTheme.Lerp(cipherX(st.BeforeSlots[l.Id]), cipherX(st.AfterSlots[l.Id]), e), Y: 0.38}
    }

    private func fridgePos(l GallerySurfaceLetter) Point {
        if restoring {
            let loc = stagger(restoreProgress.Value, l.Id, 0.38)
            let eased = 1.0 - Math.Pow(1.0 - loc, 3.0) + Math.Sin(loc * Math.PI) * 0.08 * (1.0 - loc)
            return GalleryTheme.LerpPt(l.RestoreFrom, Point{X: sourceX(l.SourceIndex), Y: 0.34}, eased)
        }
        if drawerDropping {
            let loc = stagger(drawerProgress.Value, l.DrawerRank, 0.42)
            return Point{
                X: GalleryTheme.Lerp(l.RestoreFrom.X, l.DrawerTarget.X, GalleryTheme.Smooth(loc)),
                Y: GalleryTheme.Lerp(l.RestoreFrom.Y, l.DrawerTarget.Y, loc * loc),
            }
        }
        return l.Magnet
    }

    private func fridgeRot(l GallerySurfaceLetter) float64 ->
    restoring ? l.RestoreRotation * (1.0 - GalleryTheme.Smooth(stagger(restoreProgress.Value, l.Id, 0.38)))
    : drawerDropping ? GalleryTheme.Lerp(
        l.RestoreRotation,
        l.DrawerRotation,
        GalleryTheme.Smooth(stagger(drawerProgress.Value, l.DrawerRank, 0.42))
    )
    : l.MagnetRotation

    private func ease() float64 -> GalleryTheme.Smooth(Math.Clamp(actProgress.Value, 0.0, 1.0))

    private func dispPos(l GallerySurfaceLetter) Point -> GalleryTheme.LerpPt(
        l.TransitionFrom,
        activeAct == 0 ? fridgePos(l)
        : (activeAct == 1 ? Point{X: sourceX(l.SourceIndex), Y: 0.46} : cipherTarget(l)),
        ease()
    )

    private func dispRot(l GallerySurfaceLetter) float64 -> GalleryTheme.Lerp(
        l.TransitionRotation,
        activeAct == 0 ? fridgeRot(l) : (activeAct == 1 ? -2.0 + float64(l.Id % 5) : 0.0),
        ease()
    )

    private func dispScale(l GallerySurfaceLetter) float64 ->
    GalleryTheme.Lerp(l.TransitionScale, activeAct == 0 ? 1.0 : (activeAct == 1 ? 1.08 : 0.92), ease())

    private func pauseAct(act int32) {
        if act == 0 && restoring {
            restoreProgress.Snap(restoreProgress.Value)
        } else if act == 0 && drawerDropping {
            drawerProgress.Snap(drawerProgress.Value)
        } else if act == 1 && inkStarted && inkProgress.Value < 1.0 {
            inkProgress.Snap(inkProgress.Value)
        } else if act == 2 && cipherStarted && cipherProgress.Value < 1.0 {
            cipherProgress.Snap(cipherProgress.Value)
        }
    }

    private func resumeAct(act int32) {
        if !active {
            return
        }
        if act == 0 && restoring {
            restoreProgress.To(1.0, GalleryRestoreSpec)
        } else if act == 0 && drawerDropping {
            drawerProgress.To(1.0, GalleryRestoreSpec)
        } else if act == 1 {
            inkStarted = true
            if inkProgress.Value < 1.0 {
                inkProgress.To(1.0, GalleryPerformanceSpec)
            }
        } else if act == 2 {
            cipherStarted = true
            if cipherProgress.Value < 1.0 {
                cipherProgress.To(1.0, GalleryPerformanceSpec)
            }
        }
    }

    private func cancelFridge() {
        if !restoring && !drawerDropping {
            return
        }
        for l in letters {
            l.Magnet = fridgePos(l)
            l.MagnetRotation = fridgeRot(l)
        }
        restoreProgress.Snap(restoreProgress.Value)
        drawerProgress.Snap(drawerProgress.Value)
        restoring = false
        drawerDropping = false
    }

    private func clampStage(x float64, y float64) Point ->
    Point{X: Math.Clamp(x, 0.035, 0.965), Y: Math.Clamp(y, 0.05, 0.95)}

    private func stagePoint(pos Point) Point {
        let b = stageHandle.BorderBox
        return clampStage((pos.X - b.X) / Math.Max(b.Width, 1.0), (pos.Y - b.Y) / Math.Max(b.Height, 1.0))
    }

    private func moveMagnet(l GallerySurfaceLetter, x float64, y float64) {
        cancelFridge()
        l.Magnet = clampStage(x, y)
        Rebuild()
    }

    private func inkFace(l GallerySurfaceLetter, size float64) Blob {
        let glyph = alphabet.Glyph(l.Character)
        let prog = Math.Clamp(inkProgress.Value * float64(letters.Count) - float64(l.Id), 0.0, 1.0)
        let pen = glyph.Pen(prog)
        let inkChar = (left float64, top float64, op float64) -> Container{
            Position: PositionType.Absolute,
            Left: left,
            Top: top,
            Width: size,
            Height: size * 1.35,
            Opacity: op,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            Text{
                Content: l.Character.ToString(),
                FontSize: size * 1.02,
                FontWeight: 520,
                LineHeight: 1.0,
                Color: rgb(29, 37, 46),
            },
        }
        let items = List[Blob]()
        if prog > 0.0 {
            let rev = glyph.Reveal(prog)
            items.Add(inkChar(0, 0, rev * rev * rev))
            if prog < 1.0 {
                let patch = size * 0.46
                for s in 1 ... (int32(Math.Ceiling(prog * 10.0)) + 1) {
                    let tr = glyph.Pen(Math.Min(float64(s) / 10.0, prog))
                    items.Add(
                        Container{
                            Position: PositionType.Absolute,
                            Left: pct(tr.X),
                            Top: pct(tr.Y),
                            Width: patch,
                            Height: patch,
                            Overflow: Overflow.Hidden,
                            Transform: Transform{TranslateX: -patch * 0.5, TranslateY: -patch * 0.5},
                            inkChar(patch * 0.5 - tr.X * size / 100.0, patch * 0.5 - tr.Y * size * 1.35 / 100.0, 1),
                        }
                    )
                }
            }
        }
        if prog > 0.0 && prog < 1.0 && activeAct == 1 {
            items.Add(
                Container{
                    Position: PositionType.Absolute,
                    Left: pct(pen.X),
                    Top: pct(pen.Y),
                    Width: 7,
                    Height: 7,
                    BorderRadius: 3.5,
                    BackgroundColor: rgb(54, 66, 78),
                    Transform: Transform{TranslateX: -3.5, TranslateY: -3.5},
                }
            )
        }
        return Container{Width: size, Height: size * 1.35, Position: PositionType.Relative, Children: items}
    }

    private func letterBlob(l GallerySurfaceLetter) Blob {
        let pos = dispPos(l)
        let size = Compact ? 33.0 : 43.0
        let face Blob = if activeAct == 0 {
            let box = centerBox(
                size,
                size,
                MagnetPalette[l.Id % 6],
                Text{
                    Content: l.Character.ToString(),
                    FontSize: size * 0.60,
                    FontWeight: 900,
                    Color: rgb(31, 31, 35),
                    TextShadows: []TextShadow{TextShadow{OffsetY: 1, Color: rgba(255, 255, 255, 135)}},
                },
                r: size * 0.28,
                border: rgba(255, 255, 255, 100)
            )
            box.BoxShadows = MagnetShadows
            box
        } else if activeAct == 1 {
            inkFace(l, size)
        } else {
            centerBox(
                size * 0.82,
                size * 0.82,
                rgba(21, 36, 34, 215),
                GalleryTheme.Txt(l.Character.ToString(), size * 0.574, rgb(146, 246, 192), 700),
                border: rgba(112, 230, 174, 100)
            )
        }
        return Container{
            Key: "surface-letter-${l.Id}",
            Position: PositionType.Absolute,
            Left: pct(pos.X * 100.0),
            Top: pct(pos.Y * 100.0),
            Width: size,
            Height: activeAct == 1 ? size * 1.35 : size,
            Focusable: activeAct == 0,
            Cursor: activeAct == 0 ? Cursor.Move : Cursor.Default,
            Accessibility: Accessibility{
                Role: AccessibilityRole.Button,
                Name: "Letter ${l.Character}",
                Actions: []AccessibilityAction{
                    AccessibilityAction.Increment,
                    AccessibilityAction.Decrement,
                    AccessibilityAction.Scroll,
                },
                OnAction: (req AccessibilityActionRequest) -> {
                    if activeAct != 0 {
                        return false
                    }
                    switch req.Action {
                        case AccessibilityAction.Increment: moveMagnet(l, l.Magnet.X + 0.02, l.Magnet.Y)
                        case AccessibilityAction.Decrement: moveMagnet(l, l.Magnet.X - 0.02, l.Magnet.Y)
                        case AccessibilityAction.Scroll: moveMagnet(l, req.ScrollX, req.ScrollY)
                        default: {
                            return false
                        }
                    }
                    return true
                },
            },
            Transform: Transform{
                TranslateX: -size * 0.5,
                TranslateY: -size * 0.5,
                Rotate: dispRot(l),
                Scale: dispScale(l),
            },
            DragSource: DragSource(
                (e DragStartEvent) -> {
                    if activeAct != 0 {
                        return nil
                    }
                    cancelFridge()
                    let p = stagePoint(e.WindowPosition)
                    dragId = l.Id
                    dragOffset = Point{X: l.Magnet.X - p.X, Y: l.Magnet.Y - p.Y}
                    Rebuild()
                    return DragData(l, DragEffect.Move)
                },
                (_ DragEndEvent) -> {
                    if dragId == l.Id {
                        dragId = -1
                        Rebuild()
                    }
                }
            ),
            OnKeyDown: (e KeyEvent) -> {
                if activeAct != 0 {
                    return false
                }
                let dx = e.Key == Key.Left ? -0.02 : (e.Key == Key.Right ? 0.02 : 0.0)
                let dy = e.Key == Key.Up ? -0.02 : (e.Key == Key.Down ? 0.02 : 0.0)
                if dx == 0.0 && dy == 0.0 {
                    return false
                }
                e.PreventDefault()
                e.StopPropagation()
                moveMagnet(l, l.Magnet.X + dx, l.Magnet.Y + dy)
                return true
            },
            face,
        }
    }

    private func buildSurface() Container {
        let mk = (bg Color, items List[Blob], border Color?, drop DropTarget?) -> {
            let c = absFill(bg, items, key: "act-surface")
            c.DropTarget = drop
            c.TransitionDuration = TimeSpan.FromMilliseconds(250)
            if let b = border {
                c.BorderWidth = 1
                c.BorderColor = b
            }
            return c
        }
        if activeAct == 0 {
            return mk(
                rgb(91, 70, 54),
                List[Blob](){
                    Container{
                        Position: PositionType.Absolute,
                        Left: pct(3),
                        Top: pct(3),
                        Width: pct(94),
                        Height: pct(61),
                        BackgroundGradient: LinearGradient(rgb(235, 236, 229), rgb(190, 198, 198)),
                        BorderRadius: 18,
                        BorderWidth: 2,
                        BorderColor: rgb(159, 168, 169),
                        BoxShadows: []BoxShadow{
                            BoxShadow{OffsetY: 10, Blur: 22, Spread: -4, Color: rgba(0, 0, 0, 100)}
                        },
                    },
                    Container{
                        Position: PositionType.Absolute,
                        Left: 0,
                        Right: 0,
                        Bottom: 0,
                        Height: pct(34),
                        BackgroundGradient: LinearGradient(90, rgb(116, 86, 62), rgb(73, 54, 43)),
                        BorderWidth: Edges{Top: 2},
                        BorderColor: rgba(35, 25, 20, 120),
                    },
                    Container{
                        Position: PositionType.Absolute,
                        Left: pct(5),
                        Right: pct(5),
                        Bottom: pct(4),
                        Height: pct(27),
                        BackgroundGradient: LinearGradient(90, rgb(77, 55, 43), rgb(42, 31, 27)),
                        BorderWidth: 2,
                        BorderColor: rgba(31, 22, 19, 180),
                        BoxShadows: []BoxShadow{
                            BoxShadow{OffsetY: 7, Blur: 12, Spread: -3, Color: rgba(0, 0, 0, 130), Inset: true},
                        },
                        Container{
                            Position: PositionType.Absolute,
                            Left: pct(44),
                            Top: 9,
                            Width: pct(12),
                            Height: 5,
                            BackgroundColor: rgba(205, 183, 151, 120),
                        },
                    },
                },
                nil,
                DropTarget(
                    (e DragEvent) -> e.Data.Value is GallerySurfaceLetter ? DragEffect.Move : DragEffect.None,
                    (e DragEvent) -> {
                        if e.Kind != DragEventKind.Leave {
                            if let l = e.Data.Value as GallerySurfaceLetter? {
                                if activeAct == 0 && dragId == l.Id {
                                    let p = stagePoint(e.WindowPosition)
                                    l.Magnet = clampStage(p.X + dragOffset.X, p.Y + dragOffset.Y)
                                    Rebuild()
                                }
                            }
                        }
                    }
                )
            )
        }
        if activeAct == 1 {
            return mk(
                rgb(224, 217, 198),
                List[Blob](){Container{
                        Position: PositionType.Absolute,
                        Left: pct(6),
                        Top: pct(7),
                        Width: pct(88),
                        Height: pct(86),
                        BackgroundColor: rgb(244, 239, 221),
                        BorderWidth: 1,
                        BorderColor: rgb(197, 188, 165),
                        BoxShadows: []BoxShadow{
                            BoxShadow{OffsetY: 8, Blur: 18, Spread: -4, Color: rgba(38, 31, 24, 80)}
                        },
                        Container{
                            Position: PositionType.Absolute,
                            Left: pct(7),
                            Top: 0,
                            Bottom: 0,
                            Width: 1,
                            BackgroundColor: rgba(190, 75, 67, 100)
                        },
                        Container{
                            Position: PositionType.Absolute,
                            Left: 0,
                            Right: 0,
                            Top: pct(62),
                            Height: 1,
                            BackgroundColor: rgba(90, 126, 156, 80)
                        },
                    },
                },
                nil,
                nil
            )
        }
        let rows = List[Blob]()
        let maxIdx = cipherTexts.Count - 1
        let cur = Math.Min(int32(Math.Floor(cipherProgress.Value * float64(maxIdx))), maxIdx)
        for i in Math.Max(0, cur - 4) ... cur {
            rows.Add(
                Text{
                    Key: "cipher-history-$i",
                    Content: cipherTexts[i],
                    FontSize: Compact ? 13 : 16,
                    FontWeight: 600,
                    LetterSpacing: 2,
                    Color: rgba(111, 218, 166, uint8(35 + (5 - (cur - i)) * 18)),
                }
            )
        }
        let rule = (topPct float64, a uint8) -> Container{
            Position: PositionType.Absolute,
            Left: pct(7),
            Right: pct(7),
            Top: pct(topPct),
            Height: 1,
            BackgroundColor: rgba(105, 219, 165, a),
        }
        return mk(
            rgb(9, 18, 18),
            List[Blob](){
                rule(21, 55),
                rule(57, 35),
                Column{
                    Position: PositionType.Absolute,
                    Left: pct(8),
                    Right: pct(8),
                    Bottom: pct(9),
                    Height: 122,
                    Gap: 6,
                    Children: rows
                },
            },
            rgb(39, 73, 64),
            nil
        )
    }

    private func syncFridge() {
        if restoring && restoreProgress.Value >= 0.9999 {
            for l in letters {
                l.Magnet = Point{X: sourceX(l.SourceIndex), Y: 0.34}
                l.MagnetRotation = 0.0
            }
            restoring = false
        }
        if drawerDropping && drawerProgress.Value >= 0.9999 {
            for l in letters {
                l.Magnet = l.DrawerTarget
                l.MagnetRotation = l.DrawerRotation
            }
            drawerDropping = false
        }
    }

    protected override func Build() Blob {
        syncFridge()
        let actNames = "Fridge Ink Cipher".Split(' ')
        let ctrls = List[Blob]()
        for i in 0 ... 3 {
            let act = i
            let on = activeAct == act
            let btn = GalleryTheme.ClickBtn(
                on ? GalleryTheme.Ink : GalleryTheme.SurfaceRaised,
                on ? GalleryTheme.Ink : GalleryTheme.Border,
                () -> {
                    if act == activeAct {
                        return
                    }
                    syncFridge()
                    for l in letters {
                        l.TransitionFrom = dispPos(l)
                        l.TransitionRotation = dispRot(l)
                        l.TransitionScale = dispScale(l)
                    }
                    pauseAct(activeAct)
                    dragId = -1
                    activeAct = act
                    actProgress.Snap(0.0)
                    actProgress.To(1.0, GalleryActTransitionSpec)
                    resumeAct(activeAct)
                    Rebuild()
                },
                GalleryTheme.Txt(actNames[act], 13, on ? GalleryTheme.Background : GalleryTheme.Ink, 700),
                border: on ? GalleryTheme.Ink : GalleryTheme.Border,
                focusColor: GalleryTheme.BorderStrong,
                radius: 8,
                pad: 10
            )
            btn.Accessibility = Accessibility{Role: AccessibilityRole.Button, Name: actNames[act]}
            ctrls.Add(btn)
        }
        if activeAct == 0 {
            ctrls.Add(
                GalleryTheme.GhostButton(
                    "Restore",
                    () -> {
                        cancelFridge()
                        for l in letters {
                            l.RestoreFrom = l.Magnet
                            l.RestoreRotation = l.MagnetRotation
                        }
                        restoring = true
                        restoreProgress.Snap(0.0)
                        if active {
                            restoreProgress.To(1.0, GalleryRestoreSpec)
                        }
                        Rebuild()
                    }
                )
            )
            ctrls.Add(
                GalleryTheme.GhostButton(
                    "Drawer",
                    () -> {
                        cancelFridge()
                        drawerRound++
                        let order = [18]int32{}
                        for i in 0 ... 18 {
                            order[i] = i
                        }
                        var i = 17
                        while i > 0 {
                            let j = (drawerRound * 97 + i * 53 + 11) % (i + 1)
                            let tmp = order[i]
                            order[i] = order[j]
                            order[j] = tmp
                            i--
                        }
                        for rank in 0 ... 18 {
                            let l = letters[order[rank]]
                            l.RestoreFrom = l.Magnet
                            l.RestoreRotation = l.MagnetRotation
                            l.DrawerRank = rank
                            l.DrawerTarget = Point{
                                X: 0.10 +
                                    float64(rank % 9) * 0.10 +
                                    float64((drawerRound * 19 + rank * 23) % 5 - 2) / 250.0,
                                Y: 0.79 +
                                    float64(rank / 9) * 0.095 +
                                    float64((drawerRound * 13 + rank * 7) % 3) / 300.0,
                            }
                            l.DrawerRotation = -20.0 + float64((drawerRound * 29 + rank * 31) % 41)
                        }
                        drawerDropping = true
                        drawerProgress.Snap(0.0)
                        if active {
                            drawerProgress.To(1.0, GalleryRestoreSpec)
                        }
                        Rebuild()
                    }
                )
            )
        } else {
            let act = activeAct
            ctrls.Add(
                GalleryTheme.GhostButton(
                    "Replay",
                    () -> {
                        let prog = act == 1 ? inkProgress : cipherProgress
                        if act == 1 {
                            inkStarted = true
                        } else {
                            cipherStarted = true
                        }
                        prog.Snap(0.0)
                        if active && activeAct == act {
                            prog.To(1.0, GalleryPerformanceSpec)
                        }
                        Rebuild()
                    }
                )
            )
        }
        let stageItems = List[Blob](){buildSurface()}
        for l in letters {
            stageItems.Add(letterBlob(l))
        }
        return GallerySpecimen(
            "One State, Many Surfaces",
            "Drag the magnets, replay the ink, or watch the same retained phrase solve itself.",
            Column{
                Width: pct(100),
                FlexGrow: 1,
                FlexShrink: 1,
                MinWidth: 0,
                MinHeight: 0,
                Gap: 10,
                Row{Width: pct(100), FlexWrap: FlexWrap.Wrap, Gap: 8, Children: ctrls},
                Container{
                    Handle: stageHandle,
                    Width: pct(100),
                    FlexGrow: 1,
                    FlexShrink: 1,
                    MinWidth: 0,
                    MinHeight: 0,
                    Position: PositionType.Relative,
                    BackgroundColor: GalleryTheme.SurfaceRaised,
                    BorderWidth: 1,
                    BorderColor: GalleryTheme.BorderStrong,
                    Children: stageItems,
                },
            }
        )
    }
}
