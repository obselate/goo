package Goo

import Goo
import System
import System.Collections.Generic

internal class TreeFuzz {
    let input[]uint8
    var pos int32
    var rem int32
    let cells List[FuzzCell] = List[FuzzCell]()

    init(input[]uint8) { this.input = input }
    shared { func Run(input[]uint8) -> TreeFuzz(input).Execute() }
    func Req(ok bool, op int32, msg string) {
        if !ok { throw InvalidOperationException("tree operation $op: $msg") }
    }

    func Execute() {
        let rec = Reconciler{Res: Resolver()}
        let root = rec.Mount(Container{})
        var (prev, op) = (List[Entry](), 0)
        try {
            let step = (next List[Entry]) -> {
                rec.Diff(root, Container{Children: Build(next)})
                let live = HashSet[FuzzCell]()
                Verify(root, prev, next, op, live)
                var disp = 0
                for c in cells {
                    Req(c.Disposals == (live.Contains(c) ? 0 : 1), op, "Cell disposal count")
                    disp += c.Disposals
                }
                Req(cells.Count - disp == live.Count, op, "mounts minus disposals")
                prev = next
                op++
            }
            while op == 0 || (pos < input.Length && op < 32) {
                rem = 64
                step(Decode(1))
            }
            step(List[Entry]())
        } finally { NodeLifecycle.DisposeTree(root) }
    }

    func Decode(depth int32) List[Entry] {
        let list = List[Entry]()
        if pos == input.Length { return list }
        let cnt = int32(input[pos++]) % 9
        var keys = 0
        for _ in 0 ... cnt {
            if pos == input.Length || rem == 0 { break }
            let val = int32(input[pos++])
            rem--
            let key = val >> 4 & 7
            let keyed = (val & 8) != 0 && (keys & (1 << key)) == 0
            if keyed { keys |= 1 << key }
            let e = Entry{Kind: val % 3, Key: keyed ? key.ToString() : nil}
            if depth < 3 && e.Kind != 1 { e.Kids = Decode(depth + 1) }
            list.Add(e)
        }
        return list
    }

    func Build(es List[Entry]) List[Blob] {
        let blobs = List[Blob](es.Count)
        for e in es {
            let kids IList[Blob] = e.Kids.Count == 0 ? Array.Empty[Blob]() : Build(e.Kids)
            blobs.Add(switch e.Kind {
                case 0: Container{Key: e.Key, Children: kids}
                case 1: Text{Key: e.Key, Content: "leaf"}
                case _: Cell.Mount[IList[Blob], FuzzCell](kids, () -> FuzzCell(cells), e.Key)
            })
        }
        return blobs
    }

    func Verify(
        parent Node, prev List[Entry], next List[Entry], op int32, live HashSet[FuzzCell],
        checkId bool = true
    ) {
        Req(parent.Children.Count == next.Count, op, "child count")
        let kinds = []NodeKind{NodeKind.Container, NodeKind.Text, NodeKind.Button}
        for i in 0 ... next.Count {
            let (e, node) = (next[i], parent.Children[i])
            var prior Entry?
            if let key = e.Key {
                for c in prev { if c.Key == key && c.Kind == e.Kind { prior = c } }
            } else if i < prev.Count && prev[i].Key == nil && prev[i].Kind == e.Kind {
                prior = prev[i]
            }
            Req(node.Kind == kinds[e.Kind] && node.Key == e.Key && node.Parent == parent &&
                (e.Kind != 1 || node.Content == "leaf"), op, "child order, key or kind")
            if checkId {
                if let p = prior {
                    Req(e.Kind == 2 ? node.Fiber == p.Cell : node == p.Node, op, "retained identity")
                } else {
                    for c in prev {
                        Req(e.Kind == 2 ? node.Fiber != c.Cell : node != c.Node, op, "unmatched identity reused")
                    }
                }
            }
            e.Node = node
            if e.Kind == 2 {
                guard let cell = node.Fiber as FuzzCell? else {
                    throw InvalidOperationException("tree operation $op: missing Cell")
                }
                e.Cell = cell
                Req(live.Add(cell), op, "repeated Cell")
            } else { Req(node.Fiber == nil, op, "unexpected Cell") }
            Verify(node, prior?.Kids ?? List[Entry](), e.Kids, op, live, checkId && (e.Kind != 2 || prior != nil))
        }
    }

    class Entry {
        var Kind int32
        var Key string?
        var Kids List[Entry] = List[Entry]()
        var Node Node?
        var Cell FuzzCell?
    }

    class FuzzCell : Cell[IList[Blob]], IDisposable {
        var Disposals int32
        init(cells List[FuzzCell]) { cells.Add(this) }
        protected override func Build() Blob -> Button{Children: Props}
        public func Dispose() { Disposals++ }
    }
}
