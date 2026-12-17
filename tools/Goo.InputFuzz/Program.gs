import Goo
import Goo.Audio
import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Text
import System.Threading

func Main(args[]string) {
    let env = (k string) -> Environment.GetEnvironmentVariable(k) ??
        throw InvalidOperationException("$k is required")
    let (target, current) = (env("INPUT_TARGET"), env("INPUT_CURRENT"))
    let seeds = Directory.GetFiles(args[0]).Select(File.ReadAllBytes).ToArray()
    if seeds.Length == 0 { throw InvalidOperationException("No seed fixtures") }
    let rng = Random(int32.Parse(Environment.GetEnvironmentVariable("INPUT_SEED") ?? "0"))
    let clk = Stopwatch.StartNew()
    var n int64 = 0
    for s in seeds { Check(s, target, current) }
    while clk.Elapsed < TimeSpan.FromMinutes(10) {
        let s = seeds[rng.Next(seeds.Length)]
        var inp[]uint8
        switch rng.Next(3) {
            case 0 {
                inp = cast[[]uint8](s.Clone())
                if inp.Length != 0 { inp[rng.Next(inp.Length)] ^= uint8(rng.Next(1, 256)) }
            }
            case 1 { inp = s[.. rng.Next(s.Length + 1)] }
            case _ {
                let o = seeds[rng.Next(seeds.Length)]
                let (a, b) = (rng.Next(s.Length + 1), rng.Next(o.Length + 1))
                inp = [a + o.Length - b]uint8
                s.AsSpan(0, a).CopyTo(inp)
                o.AsSpan(b).CopyTo(inp.AsSpan(a))
            }
        }
        Check(inp, target, current)
        n++
    }
    Console.WriteLine("Completed $n generated $target inputs in ${clk.Elapsed}.")
}

func Check(inp[]uint8, target string, current string) {
    try {
        switch target {
            case "svg" {
                try { SvgSource.Parse(Encoding.UTF8.GetString(inp)) }
                catch (_ SvgParseException) { }
            }
            case "raster" {
                try {
                    using let _ = ImageSource.FromBytes(
                        inp, ImageDecodeOptions.Default, CancellationToken.None)
                } catch (e Exception) when e is InvalidDataException or NotSupportedException or IOException { }
            }
            case "wav" {
                try { SoundSource.FromWav(inp) }
                catch (e Exception) when e is InvalidDataException or NotSupportedException or
                    ArgumentOutOfRangeException { }
            }
            case "text" { TextFuzz.Run(inp) }
            case "tree" { TreeFuzz.Run(inp) }
            case "pointer" { PointerFuzz.Run(inp) }
            case _ { throw ArgumentException("Unknown managed input target") }
        }
    } catch {
        File.WriteAllBytes(current, inp)
        rethrow
    }
}

internal class PointerFuzz {
    class Contact {
        var Held bool
        var Pri bool
        var Drag bool
        var Started bool
        var Pan bool
        var Panning bool
        var Btn PointerButton
        var LastBtn PointerButton
        var Cap int32 = -1
        var Act int32 = -1
        var Click int32 = -1
        var LastTgt int32 = -1
        var Cnt int32
        var X float32
        var Y float32
        var PanY float32
        var LastX float32
        var LastY float32
        var LastT float64 = -10
        var Id PointerContact?
    }

    struct Step {
        var Mask int32
        var ObsMask int32
        var MoveMask int32
        var ObsMove int32
        var Kind PointerEventKind
        var Cnt int32
        var Contact int32
        var Cap int32
        var Click int32
        var ObsClick int32
        var Phase GesturePhase
        var Drag bool
        var ObsDrag bool
    }

    const KM PointerEventKind = PointerEventKind.Move
    const KP PointerEventKind = PointerEventKind.Press
    const KR PointerEventKind = PointerEventKind.Release
    const KC PointerEventKind = PointerEventKind.Cancel
    const KW PointerEventKind = PointerEventKind.Wheel
    const BP PointerButton = PointerButton.Primary
    const PM PointerDevice = PointerDevice.Mouse
    const PT PointerDevice = PointerDevice.Touch

    let contacts[]Contact = []Contact{Contact(), Contact(), Contact(), Contact()}
    let parents[]int32 = []int32{-1, 0, 1, 0, 3, 4, 0, 0}
    let hovered[]bool = [8]bool
    var nodes[]Node
    var op int32
    var time float64 = 1
    var touchSeq bool
    var priTouch int32 = -1
    var dragOwner int32 = -1
    var scroll float32
    var scrollTgt float32
    var hoverMask int32
    var s Step
    var resolver Resolver
    var root Node
    var layout Layout
    var pointer PointerInput
    var text TextInput

    shared { func Run(input[]uint8) -> PointerFuzz().RunEvents(input) }

    func Abs(v float32) float32 -> MathF.Abs(v)
    func Req(ok bool, msg string) { if !ok { throw InvalidOperationException("pointer operation $op: $msg") } }

    func Path(t int32) int32 {
        var (m, c) = (0, t)
        while c >= 0 {
            m |= 1 << c
            c = parents[c]
        }
        return m
    }

    func Hit(x float32, y float32) int32 {
        if x < 0 || x >= 300 || y < 0 || y >= 220 { return -1 }
        if x < 100 && y >= 120 && y < 180 { return 7 }
        if x >= 40 && x < 100 && y >= 20 && y < 60 { return 6 }
        if x >= 140 && x < 260 && y < 100 { return x < 200 && y + scroll < 40 ? 5 : 4 }
        if x < 120 && y < 80 { return x < 60 && y < 40 ? 2 : 1 }
        return 0
    }

    func Obs(idx int32, kind PointerEventKind, ev PointerEvent) {
        let bit = 1 << idx
        if kind == KM && s.Kind == KC {
            Req((s.MoveMask & bit) != 0 && (s.ObsMove & bit) == 0, "move before scroll claim")
            s.ObsMove |= bit
        } else {
            Req(kind == s.Kind && (s.Mask & bit) != 0 && (s.ObsMask & bit) == 0,
                "routed path, handler $idx, actual $kind, expected ${s.Kind}, mask ${s.Mask}")
            s.ObsMask |= bit
        }
        let cid = ev.Device == PM ? 0 : int32(ev.PointerId) + 1
        Req(cid == s.Contact && ev.ClickCount == s.Cnt, "pointer identity or click count")
        let cap = ev.Control?.CaptureOwner
        Req(s.Cap < 0 ? cap == nil : cap == nodes[s.Cap], "capture route")
        if ev.Device == PT { contacts[cid].Id = ev.Identity }
        if kind == KP && idx == 7 { ev.Capture() }
    }

    func Hover(idx int32, enter bool, ev PointerEvent) {
        Req(ev.Device == PM && ev.PointerId == 0 && hovered[idx] != enter,
            "mouse-only hover identity or alternation")
        hovered[idx] = enter
    }

    func RunEvents(input[]uint8) {
        let mk = (w float32, h float32, l float32, t float32, abs bool) -> Container{
            Position: abs ? PositionType.Absolute : PositionType.Relative,
            Left: l, Top: t, Width: w, Height: h
        }
        let blobs = []Container{
            mk(300, 220, 0, 0, false), mk(120, 80, 0, 0, true), mk(60, 40, 0, 0, false),
            Container{Position: PositionType.Absolute, Left: 140, Width: 120, Height: 100, OverflowY: Overflow.Scroll},
            Container{
                Width: 120, Height: 300, FlexShrink: 0, PointerDragThreshold: 8,
                PointerDragAxis: LayoutAxis.Horizontal
            },
            mk(60, 40, 0, 0, false), mk(60, 40, 40, 20, true), mk(100, 60, 0, 120, true)
        }
        for i in 0 ... blobs.Length {
            let (idx, b) = (i, blobs[i])
            b.OnPointerDown = e -> Obs(idx, KP, e)
            b.OnPointerMove = e -> Obs(idx, KM, e)
            b.OnPointerUp = e -> Obs(idx, KR, e)
            b.OnPointerCancel = e -> Obs(idx, KC, e)
            b.OnPointerEnter = e -> Hover(idx, true, e)
            b.OnPointerLeave = e -> Hover(idx, false, e)
            b.OnClick = () -> {
                Req(s.ObsClick < 0, "one click callback per release")
                s.ObsClick = idx
            }
            b.OnWheel = e -> {
                let bit = 1 << idx
                Req(s.Kind == KW && (s.Mask & bit) != 0 && (s.ObsMask & bit) == 0, "wheel callback route")
                s.ObsMask |= bit
                e.PreventDefault()
            }
            if idx > 0 { blobs[parents[idx]].Children.Add(b) }
        }
        blobs[4].OnPointerDrag = e -> {
            Req(s.Drag && !s.ObsDrag && e.Phase == s.Phase &&
                (e.Phase != GesturePhase.Started || Math.Abs(e.Translation.X) >= 8), "pointer drag")
            s.ObsDrag = true
        }
        resolver = Resolver()
        root = Reconciler{Res: resolver}.Mount(blobs[0])
        layout = Layout()
        let focus = FocusManager()
        pointer = PointerInput(focus, InputEventQueue())
        text = TextInput(focus)
        let c = root.Children
        nodes = []Node{
            root, c[0], c[0].Children[0], c[1], c[1].Children[0],
            c[1].Children[0].Children[0], c[2], c[3]
        }
        let kinds = []PointerEventKind{KM, KP, KR, KC, KW}
        try {
            layout.Calculate(root, 300, 220)
            var off = 0
            let nxt = () -> off < input.Length ? int32(input[off++]) : 0
            while off < input.Length && op < 128 {
                let code = int32(input[off++])
                let x = off < input.Length ? float32(int32(input[off++]) % 80 * 4 - 8) : 0.0F
                let y = off < input.Length ? float32(int32(input[off++]) % 60 * 4 - 8) : 0.0F
                time += float64(nxt()) * 0.002
                let id = (code & 8) == 0 ? 0 : 1 + (code >> 4) % 3
                let btn = id == 0 ? PointerButton(1 + (code >> 5) % 5) : BP
                var k = kinds[code % 5]
                if k == KP && contacts[id].Held { k = KR }
                if k == KR && !contacts[id].Held { k = KM }
                Send(id, k, x, y, btn)
            }
            for id in 0 ... contacts.Length { Send(id, KC, 0, 0, BP) }
            Req(!pointer.RetainsInteraction(root), "all captures and interactions released")
        } finally { NodeLifecycle.DisposeTree(root) }
    }

    func Send(id int32, kind PointerEventKind, x float32, y float32, btn PointerButton) {
        var st = contacts[id]
        let (ex, hit) = (id == 0 || st.Held, Hit(x, y))
        let pHit = Path(hit)
        s = Step{Contact: id, Cap: st.Cap, Kind: kind, Click: -1, ObsClick: -1}
        switch kind {
            case KW { if ex { s.Mask = pHit } }
            case KP {
                if id > 0 && !touchSeq { (touchSeq, priTouch) = (true, id) }
                let pri = id == 0 || priTouch == id
                let rep = hit >= 0 && hit == st.LastTgt && btn == st.LastBtn &&
                    time - st.LastT < 0.4 && Abs(x - st.LastX) < 4 && Abs(y - st.LastY) < 4
                let cnt = rep ? Math.Min(3, st.Cnt + 1) : 1
                let drag = btn == BP && (pHit & 16) != 0 && dragOwner < 0
                if drag { dragOwner = id }
                let pan = btn == BP && (pHit & 16) != 0 && id > 0 && pri
                if pan { scrollTgt = scroll }
                st = Contact{
                    Held: true, Pri: pri, Drag: drag, Pan: pan, Btn: btn, LastBtn: btn,
                    Cap: hit == 7 ? 7 : -1, Act: hit, Click: btn == BP && pri ? hit : -1,
                    LastTgt: hit, Cnt: cnt, X: x, Y: y, PanY: y, LastX: x, LastY: y, LastT: time, Id: st.Id
                }
                contacts[id] = st
                s.Cnt = cnt
                s.Mask = pHit
            }
            case KC {
                if ex && st.Held {
                    s.Mask = Path(st.Cap >= 0 ? st.Cap : st.Act)
                    if st.Started { (s.Drag, s.Phase) = (true, GesturePhase.Canceled) }
                }
                (st.LastTgt, st.Cnt) = (-1, 0)
            }
            case KM, KR {
                if !ex { }
                else if st.Panning || (kind == KM && st.Pan && st.Cap < 0 && Abs(y - st.Y) >= 8) {
                    if !st.Panning {
                        s.Kind = KC
                        if !st.Drag { s.MoveMask = pHit }
                        s.Mask = Path(st.Act)
                        if dragOwner == id { dragOwner = -1 }
                        (st.Drag, st.Act, st.Click, st.Panning) = (false, -1, -1, true)
                    }
                    scroll = Math.Clamp(scroll + st.PanY - y, 0.0F, 200.0F)
                    (scrollTgt, st.PanY) = (scroll, y)
                } else {
                    s.Mask = Path(st.Cap >= 0 ? st.Cap : st.Drag && !st.Started ? st.Act : hit)
                    if Abs(x - st.LastX) >= 4 || Abs(y - st.LastY) >= 4 ||
                        (kind == KR && hit != st.LastTgt) { st.LastTgt = -1 }
                    if kind == KR { s.Cnt = st.Cnt }
                    if st.Drag {
                        if !st.Started && kind == KM && Abs(x - st.X) >= 8 {
                            (st.Started, st.Cap, st.Click, st.LastTgt) = (true, 4, -1, -1)
                            (s.Phase, s.Drag) = (GesturePhase.Started, true)
                        } else if st.Started {
                            (s.Phase, s.Drag, st.LastTgt) = (
                                kind == KR ? GesturePhase.Completed : GesturePhase.Changed, true, -1)
                        }
                    }
                    if kind == KR && st.Btn == BP && st.Pri && st.Click >= 0 &&
                        (pHit & Path(st.Click)) == Path(st.Click) { s.Click = st.Click }
                    if kind == KM && id == 0 { hoverMask = pHit }
                }
            }
        }
        if s.Kind == KC { s.Cap = -1 }
        pointer.Dispatch(QueuedPointerEvent{
            Kind: kind, PointerId: id == 0 ? 0 : int64(id - 1), Device: id == 0 ? PM : PT,
            X: x, Y: y, Button: kind == KR ? st.Btn : btn, ReceivedTime: time, DY: 1
        }, root, resolver, time, text)
        Req(s.ObsMask == s.Mask && s.ObsMove == s.MoveMask && s.ObsClick == s.Click && s.ObsDrag == s.Drag,
            "routed callback, move, click or drag")
        if kind is KR or KC {
            contacts[id] = Contact{
                Id: st.Id, LastTgt: id > 0 ? -1 : st.LastTgt, LastBtn: st.LastBtn,
                LastT: st.LastT, LastX: st.LastX, LastY: st.LastY, Cnt: id > 0 ? 0 : st.Cnt
            }
            if dragOwner == id { dragOwner = -1 }
            if priTouch == id { priTouch = -1 }
        }
        for c in contacts {
            if let ident = c.Id {
                Req(c.Cap < 0 ? ident.CaptureTarget == nil : ident.CaptureTarget == nodes[c.Cap],
                    "per-contact capture released")
            }
        }
        if !contacts[1 ..].Any(c -> c.Held) { touchSeq = false }
        if !contacts.Any(c -> c.Held) { Req(!pointer.RetainsInteraction(root), "capture released") }
        Req(nodes[3].ScrollY == scroll && nodes[3].ScrollTargetY == scrollTgt, "vertical scroll")
        for i in 0 ... nodes.Length {
            Req(hovered[i] == ((hoverMask & (1 << i)) != 0) && nodes[i].Hovered == hovered[i], "hover state")
        }
        layout.RefreshScrollPlacement(root, root)
        resolver.Flush()
        op++
    }
}

internal class TextFuzz {
    shared {
        let alpha[]string = []string{"", "a", " b", "\n", "\r", "\r\n", "😀", "\u0301", "e\u0301", "👩‍💻"}
        let moves[]TextCommandKind = []TextCommandKind{
            TextCommandKind.MoveLeft, TextCommandKind.MoveRight, TextCommandKind.MoveWordLeft,
            TextCommandKind.MoveWordRight, TextCommandKind.MoveUp, TextCommandKind.MoveDown,
            TextCommandKind.MoveLineStart, TextCommandKind.MoveLineEnd, TextCommandKind.MoveDocumentStart,
            TextCommandKind.MoveDocumentEnd, TextCommandKind.PageUp, TextCommandKind.PageDown
        }
        const CCan TextCommandKind = TextCommandKind.CancelComposition
        const CUndo TextCommandKind = TextCommandKind.Undo
        const CRedo TextCommandKind = TextCommandKind.Redo

        func Rng(a int32, b int32) TextRange -> TextRange(Math.Min(a, b), Math.Abs(a - b))
        func Req(ok bool, op int32, msg string) {
            if !ok { throw InvalidOperationException("Operation $op: $msg") }
        }
        func Bound(starts[]int32, len int32, val int32) int32 ->
            val % (starts.Length + 1) == starts.Length ? len : starts[val % (starts.Length + 1)]

        func Run(input[]uint8) {
            let initText = "a😀 e\u0301\r\nlast\n"
            let doc = TextDocument(initText)
            using let ctrl = TextEditorController(doc)
            let hist = List[string]{initText}
            var (refText, ver, cur, op) = (initText, 0, 0, 0)
            var preedit string? = nil
            var compRng = TextRange{}
            let exec = (k TextCommandKind) -> ctrl.Execute(TextCommand{Kind: k})
            let nextB = () -> cur < input.Length ? int32(input[cur++]) : 0
            Verify(doc, ctrl, refText, op)
            while cur < input.Length && op < 64 {
                let (k, a, b, c) = (int32(input[cur++]) % 30, nextB(), nextB(), nextB())
                op++
                let (txt, starts, sel) = (alpha[c % alpha.Length],
                    StringInfo.ParseCombiningCharacters(refText), ctrl.Selection)
                let (p1, p2) = (Bound(starts, refText.Length, a), Bound(starts, refText.Length, b))
                var (rng, ins, edit) = (Rng(sel.Anchor.Offset, sel.Active.Offset), "", false)
                if k <= 5 || k is 22 or 23 or 27 {
                    exec(CCan)
                    preedit = nil
                }
                ctrl.BreakUndoGroup()
                if k >= 6 && k <= 17 {
                    ctrl.Execute(TextCommand{Kind: moves[k - 6], ExtendSelection: (a & 1) != 0})
                } else {
                    switch k {
                        case 0, 1, 2 {
                            rng = k == 0 ? TextRange(p1, 0) : Rng(p1, p2)
                            ins = k == 1 ? "" : txt
                            doc.Apply(TextChange(rng, ins))
                            edit = rng.Length != 0 || ins.Length != 0
                        }
                        case 3 {
                            ins = txt
                            ctrl.Execute(TextCommand{Kind: TextCommandKind.Insert, Text: txt})
                            edit = txt.Length != 0
                        }
                        case 4, 5 {
                            if rng.Length == 0 {
                                let caret = sel.Active.Offset
                                let edge = k == 4 ? starts.LastOrDefault(s -> s < caret)
                                    : starts.Cast[int32?]().FirstOrDefault(s -> s > caret) ?? refText.Length
                                rng = Rng(caret, edge)
                            }
                            exec(k == 4 ? TextCommandKind.DeleteBackward : TextCommandKind.DeleteForward)
                            edit = rng.Length != 0
                        }
                        case 18 {
                            exec(TextCommandKind.SelectAll)
                            Req(ctrl.Selection.Anchor.Offset == 0 &&
                                ctrl.Selection.Active.Offset == refText.Length, op, "select-all range")
                        }
                        case 19, 20, 21 {
                            ctrl.Selection = TextSelection(
                                TextPosition(p1, TextAffinity.Upstream),
                                TextPosition(p2, TextAffinity.Downstream))
                        }
                        case 22, 23 {
                            let undo = k == 22
                            let exp = undo ? ver > 0 : ver + 1 < hist.Count
                            Req(exec(undo ? CUndo : CRedo) == exp, op,
                                undo ? "undo availability" : "redo availability")
                            if exp { ver += undo ? -1 : 1 }
                            refText = hist[ver]
                        }
                        case 24, 25 {
                            if preedit == nil {
                                compRng = rng
                                preedit = ""
                            }
                            if k == 24 { exec(TextCommandKind.BeginComposition) }
                            else {
                                preedit = txt
                                ctrl.UpdateComposition(txt, (a & 1) == 0 ? 0 : txt.Length, 0)
                            }
                        }
                        case 26, 28 {
                            rng = preedit != nil ? compRng : rng
                            ins = k == 28 ? txt : (preedit ?? "")
                            if k == 28 { ctrl.CommitComposition(txt) } else { ctrl.CommitComposition() }
                            preedit = nil
                            edit = rng.Length != 0 || ins.Length != 0
                        }
                        case 27 { }
                        case _ {
                            let q = Rng(p1, p2)
                            Req(doc.GetText(q) == refText.Substring(q.Start, q.Length), op, "queried text range")
                        }
                    }
                }
                if edit {
                    refText = refText.Remove(rng.Start, rng.Length).Insert(rng.Start, ins)
                    if ver + 1 < hist.Count { hist.RemoveRange(ver + 1, hist.Count - ver - 1) }
                    hist.Add(refText)
                    ver++
                }
                Verify(doc, ctrl, refText, op)
                Req(doc.CanUndo == (ver > 0) && doc.CanRedo == (ver + 1 < hist.Count), op, "history availability")
                Req((ctrl.Composition != nil) == (preedit != nil) &&
                    (preedit == nil || (ctrl.Composition!!.Text == preedit &&
                        ctrl.Composition!!.Range == compRng)), op, "transient composition")
            }
            let fin = ver
            exec(CCan)
            let walk = (tgt int32, cmd TextCommandKind, msg string) -> {
                while ver != tgt {
                    let ok = exec(cmd)
                    if msg != "" { Req(ok, op, msg) }
                    ver += cmd == CUndo ? -1 : 1
                    Verify(doc, ctrl, hist[ver], ++op)
                }
            }
            walk(0, CUndo, "undo to initial text")
            walk(hist.Count - 1, CRedo, "redo to final text")
            walk(fin, CUndo, "")
            Req(doc.GetText() == refText, op, "history round trip")
        }

        func Verify(doc TextDocument, ctrl TextEditorController, refText string, op int32) {
            Req(doc.GetText() == refText && doc.Length == refText.Length, op, "reference text")
            let starts = StringInfo.ParseCombiningCharacters(refText)
            for off in []int32{ctrl.Selection.Anchor.Offset, ctrl.Selection.Active.Offset} {
                Req(off >= 0 && off <= refText.Length &&
                    (off == refText.Length || Array.IndexOf(starts, off) >= 0), op, "grapheme boundary at $off")
            }
            var (line, st, off) = (0, 0, 0)
            while off <= refText.Length {
                if off == refText.Length || !Char.IsLowSurrogate(refText[off]) {
                    Req(doc.GetLineIndex(off) == line, op, "line index at $off")
                }
                if off == refText.Length || refText[off] is '\r' or '\n' {
                    Req(line < doc.LineCount && doc.GetLineRange(line) == TextRange(st, off - st) &&
                        doc.GetLineText(line) == refText.Substring(st, off - st), op, "line $line range")
                    if off == refText.Length { break }
                    if refText[off] == '\r' && off + 1 < refText.Length && refText[off + 1] == '\n' {
                        Req(doc.GetLineIndex(off + 1) == line, op, "CRLF line index")
                        off++
                    }
                    line++
                    st = off + 1
                }
                off++
            }
            Req(doc.LineCount == line + 1 && doc.GetLineIndex(refText.Length) == line, op, "line count")
        }
    }
}
