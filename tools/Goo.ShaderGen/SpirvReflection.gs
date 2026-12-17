import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Linq
import System.Text

internal data class SpirvInterface(Location int32, Type string) { }
internal data class SpirvPushConstantMember(Offset int32, Type string) { }
internal data class SpirvPushConstant(Size int32, Members IReadOnlyList[SpirvPushConstantMember]) { }
internal data class SpirvStorageMember(Offset int32, Type string) { }

internal data class SpirvDescriptor(
    Set int32, Binding int32, Type string, Count int32, StorageStride int32?,
    StorageMembers IReadOnlyList[SpirvStorageMember], ImageDimension string?, ImageArrayed bool?
) { }

internal data class SpirvModuleReflection(
    Stage string, EntryPoint string, Inputs IReadOnlyList[SpirvInterface],
    Outputs IReadOnlyList[SpirvInterface], PushConstant SpirvPushConstant?,
    DescriptorCount int32, Descriptors IReadOnlyList[SpirvDescriptor],
    Capabilities IReadOnlyList[uint32], Extensions IReadOnlyList[string]
) { }

internal shared class SpirvReflection {
    func Read(bytes[]uint8, allowVersion15 bool = false) SpirvModuleReflection ->
        SpirvReader().Read(bytes, allowVersion15)
}

internal class SpirvReader {
    data struct TypeInfo(Op uint32, Args[]uint32) { }
    data struct VarInfo(TypeId uint32, Sc uint32) { }
    data struct EpInfo(Model uint32, Name string, Ifaces[]uint32) { }
    class Dec {
        var Loc int32?
        var Bind int32?
        var Set int32?
    }

    let types Dictionary[uint32, TypeInfo] = Dictionary[uint32, TypeInfo]()
    let vars Dictionary[uint32, VarInfo] = Dictionary[uint32, VarInfo]()
    let decs Dictionary[uint32, Dec] = Dictionary[uint32, Dec]()
    let offs Dictionary[(uint32, uint32), int32] = Dictionary[(uint32, uint32), int32]()
    let strides Dictionary[uint32, int32] = Dictionary[uint32, int32]()
    let consts Dictionary[uint32, uint64] = Dictionary[uint32, uint64]()
    let eps List[EpInfo] = List[EpInfo]()
    let caps List[uint32] = List[uint32]()
    let exts List[string] = List[string]()

    func Fail(m string) Exception -> InvalidOperationException(m)
    func Req(ok bool, m string) { if !ok { throw Fail(m) } }
    func I32(v uint32) int32 -> checked(int32(v))
    func Ty(id uint32) TypeInfo ->
        types.TryGetValue(id, out var t) ? t : throw Fail("SPIR-V type %$id is missing")
    func Cst(id uint32, m string) uint64 -> consts.TryGetValue(id, out var v) ? v : throw Fail(m)
    func Off(sid uint32, i uint32, m string) int32 -> offs.TryGetValue((sid, i), out var o) ? o : throw Fail(m)
    func Ptr(id uint32, sc uint32?, m string) uint32 {
        let p = Ty(id)
        Req(p.Op == 32u && p.Args.Length == 2 && (sc == nil || p.Args[0] == sc), m)
        return p.Args[1]
    }
    func GetDec(id uint32) Dec {
        if !decs.TryGetValue(id, out var d) {
            d = Dec()
            decs.Add(id, d)
        }
        return d
    }

    func Read(bytes[]uint8, allowV15 bool) SpirvModuleReflection {
        Req(bytes.Length >= 20 && (bytes.Length & 3) == 0, "SPIR-V byte length is invalid")
        let w = [bytes.Length / 4]uint32
        for i in 0 ... w.Length { w[i] = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(i * 4, 4)) }
        Req(w[0] == 0x07230203u, "SPIR-V magic is invalid")
        Req(w[1] == 0x00010600u || (allowV15 && w[1] == 0x00010500u),
            "SPIR-V version must be ${allowV15 ? "1.5 or 1.6" : "1.6"}, found 0x${w[1]:x8}")
        var cur = 5
        while cur < w.Length {
            let wc = int32(w[cur] >> 16)
            Req(wc > 0 && cur + wc <= w.Length, "Invalid SPIR-V instruction at word $cur")
            ReadOp(w, cur, wc, w[cur] & 0xffffu)
            cur += wc
        }
        Req(eps.Count == 1, "SPIR-V module must contain one entry point, found ${eps.Count}")
        let ep = eps[0]
        let stage = switch ep.Model {
            case 0: "vertex"
            case 4: "fragment"
            case 5: "compute"
            default: throw Fail("Unsupported SPIR-V execution model ${ep.Model}")
        }
        let (ifaces, ins, outs, descs) = (HashSet[uint32](ep.Ifaces), List[SpirvInterface](),
            List[SpirvInterface](), List[SpirvDescriptor]())
        var pc SpirvPushConstant? = nil
        for (id, v) in vars.OrderBy(p -> p.Key) {
            if v.Sc is 0u or 2u or 12u {
                let d = GetDec(id)
                Req(d.Bind != nil && d.Set != nil, "Descriptor variable %$id lacks set or binding")
                descs.Add(ReflectDesc(d.Set!!, d.Bind!!, v.TypeId, v.Sc))
            } else if v.Sc == 9u {
                Req(pc == nil, "SPIR-V module has multiple push-constant variables")
                pc = ReflectPush(v.TypeId)
            } else if ifaces.Contains(id) && (v.Sc is 1u or 3u) {
                let d = GetDec(id)
                if d.Loc == nil { continue }
                let item = SpirvInterface(d.Loc!!,
                    RenderType(Ptr(v.TypeId, nil, "Interface type %${v.TypeId} is not a pointer")))
                if v.Sc == 1u { ins.Add(item) } else { outs.Add(item) }
            }
        }
        let ord = descs.OrderBy(d -> d.Set).ThenBy(d -> d.Binding).ToArray()
        return SpirvModuleReflection(
            stage, ep.Name, ins.OrderBy(v -> v.Location).ToArray(), outs.OrderBy(v -> v.Location).ToArray(),
            pc, ord.Length, ord, caps.Distinct().Order().ToArray(),
            exts.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray())
    }

    func ReadOp(w[]uint32, c int32, wc int32, op uint32) {
        switch op {
            case 17u { caps.Add(w[c + 1]) }
            case 10u { exts.Add(ReadStr(w, c + 1, c + wc).Val) }
            case 15u {
                let (name, nx) = ReadStr(w, c + 3, c + wc)
                eps.Add(EpInfo(w[c + 1], name, w[nx .. (c + wc)]))
            }
            case 71u {
                let (t, d) = (w[c + 1], GetDec(w[c + 1]))
                switch w[c + 2] {
                    case 30u { d.Loc = I32(w[c + 3]) }
                    case 33u { d.Bind = I32(w[c + 3]) }
                    case 34u { d.Set = I32(w[c + 3]) }
                    case 6u { strides[t] = I32(w[c + 3]) }
                    case _ { }
                }
            }
            case 72u { if w[c + 3] == 35u { offs[(w[c + 1], w[c + 2])] = I32(w[c + 4]) } }
            case 21u, 22u, 23u, 24u, 25u, 26u, 27u, 28u, 29u, 30u, 32u {
                types[w[c + 1]] = TypeInfo(op, w[(c + 2) .. (c + wc)])
            }
            case 43u {
                let bits = I32(Ty(w[c + 1]).Args[0])
                consts[w[c + 2]] = bits <= 32 ? uint64(w[c + 3])
                    : uint64(w[c + 3]) | (uint64(w[c + 4]) << 32)
            }
            case 59u { vars[w[c + 2]] = VarInfo(w[c + 1], w[c + 3]) }
            case _ { }
        }
    }

    func ReflectDesc(set int32, bind int32, ptrId uint32, sc uint32) SpirvDescriptor {
        let pt = Ptr(ptrId, sc, "Descriptor variable has an invalid pointer type")
        let (dt, cnt) = ReflectPointee(pt, sc)
        let (dim, arr) = ReflectImg(pt)
        let (stride, mems) = sc == 12u ? ReflectStorage(pt)
            : (default(int32?), IReadOnlyList[SpirvStorageMember](Array.Empty[SpirvStorageMember]()))
        return SpirvDescriptor(set, bind, dt, cnt, stride, mems, dim, arr)
    }

    func ReflectImg(id uint32) (string?, bool?) {
        var t = Ty(id)
        while t.Op == 28u { t = Ty(t.Args[0]) }
        if t.Op == 27u { t = Ty(t.Args[0]) }
        if t.Op != 25u { return (nil, nil) }
        let dims = "1d 2d 3d cube rect buffer subpass-data".Split(' ')
        Req(t.Args[1] < uint32(dims.Length), "Image type has unsupported dimension ${t.Args[1]}")
        return (dims[t.Args[1]], t.Args[3] != 0u)
    }

    func ReflectStorage(id uint32) (int32?, IReadOnlyList[SpirvStorageMember]) {
        let blk = Ty(id)
        let empty IReadOnlyList[SpirvStorageMember] = Array.Empty[SpirvStorageMember]()
        if blk.Op != 30u { return (nil, empty) }
        for mId in blk.Args {
            let mt = Ty(mId)
            if mt.Op != 29u { continue }
            Req(strides.TryGetValue(mId, out var stride),
                "Storage-buffer runtime array %$mId lacks an ArrayStride")
            let (elId, el) = (mt.Args[0], Ty(mt.Args[0]))
            if el.Op != 30u { return (stride, empty) }
            let list = List[SpirvStorageMember]()
            for i in 0 ... el.Args.Length {
                list.Add(SpirvStorageMember(
                    Off(elId, uint32(i), "Storage-buffer member $i lacks an offset"), RenderType(el.Args[i])))
            }
            return (stride, list)
        }
        return (nil, empty)
    }

    func ReflectPointee(id uint32, sc uint32) (string, int32) {
        let t = Ty(id)
        switch t.Op {
            case 28u {
                let msg = "Descriptor array %$id has an invalid length"
                let len = Cst(t.Args[1], msg)
                Req(len <= uint64(int32.MaxValue), msg)
                let (et, ec) = ReflectPointee(t.Args[0], sc)
                return (et, checked(int32(len) * ec))
            }
            case 27u { return ("combined-image-sampler", 1) }
            case 26u { return ("sampler", 1) }
            case 25u {
                Req(t.Args.Length > 5, "Image descriptor %$id lacks its sampled operand")
                if t.Args[1] == 5u && t.Args[5] == 1u { return ("uniform-texel-buffer", 1) }
                return switch t.Args[5] {
                    case 1u: ("sampled-image", 1)
                    case 2u: ("storage-image", 1)
                    default: throw Fail("Image descriptor %$id has unsupported sampled operand ${t.Args[5]}")
                }
            }
            case 30u {
                return switch sc {
                    case 2u: ("uniform-buffer", 1)
                    case 12u: ("storage-buffer", 1)
                    default: throw Fail("Struct descriptor %$id has unsupported storage class $sc")
                }
            }
            case _ { throw Fail("Unsupported descriptor SPIR-V type opcode ${t.Op}") }
        }
    }

    func ReflectPush(ptrId uint32) SpirvPushConstant {
        let sid = Ptr(ptrId, 9u, "Push-constant variable has an invalid pointer type")
        let st = Ty(sid)
        Req(st.Op == 30u, "Push-constant pointer does not reference a struct")
        let mems = List[SpirvPushConstantMember]()
        var sz = 0
        for i in 0 ... st.Args.Length {
            let off = Off(sid, uint32(i), "Push-constant member $i lacks an offset")
            let mId = UnwrapPush(st.Args[i])
            mems.Add(SpirvPushConstantMember(off, RenderType(mId)))
            sz = Math.Max(sz, checked(off + SizeOf(mId)))
        }
        return SpirvPushConstant(sz, mems)
    }

    func UnwrapPush(id uint32) uint32 {
        let w = Ty(id)
        if w.Op != 30u { return id }
        const pw = "Push-constant wrapper "
        Req(w.Args.Length == 1, "$pw%$id must contain exactly one member")
        Req(offs.TryGetValue((id, 0u), out var off) && off == 0, "$pw%$id member must have offset zero")
        let (mId, m) = (w.Args[0], Ty(w.Args[0]))
        Req(m.Op == 28u && m.Args.Length == 2, "$pw%$id must contain one fixed array")
        Req(strides.TryGetValue(mId, out var st), "${pw}array %$mId lacks an ArrayStride")
        Req(st == SizeOf(m.Args[0]), "${pw}array %$mId has unsupported stride $st")
        return mId
    }

    func RenderType(id uint32) string {
        let t = Ty(id)
        if t.Op == 22u { return t.Args[0] == 32u ? "float" : "float${t.Args[0]}" }
        if t.Op == 21u {
            let p = t.Args[1] == 0u ? "u" : ""
            return t.Args[0] == 32u ? "${p}int" : "${p}int${t.Args[0]}"
        }
        if t.Op == 23u {
            let el = RenderType(t.Args[0])
            let p = switch el { case "float": "vec" case "int": "ivec" case "uint": "uvec" default: "${el}vec" }
            return "$p${t.Args[1]}"
        }
        if t.Op == 24u {
            let col = Ty(t.Args[0])
            Req(col.Op == 23u && col.Args.Length == 2 && RenderType(col.Args[0]) == "float",
                "Unsupported matrix type %$id")
            return t.Args[1] == col.Args[1] ? "mat${t.Args[1]}" : "mat${t.Args[1]}x${col.Args[1]}"
        }
        if t.Op == 28u {
            return "${RenderType(t.Args[0])}[${Cst(t.Args[1], "Array type %$id has an unknown length")}]"
        }
        throw Fail("Unsupported reflected SPIR-V type opcode ${t.Op}")
    }

    func SizeOf(id uint32) int32 {
        let t = Ty(id)
        return switch t.Op {
            case 21u, 22u: I32(t.Args[0]) / 8
            case 23u, 24u: checked(SizeOf(t.Args[0]) * I32(t.Args[1]))
            case 28u: checked(SizeOf(t.Args[0]) * int32(Cst(t.Args[1], "Array type %$id has an unknown length")))
            default: throw Fail("Unsupported SPIR-V size opcode ${t.Op}")
        }
    }

    func ReadStr(w[]uint32, start int32, end int32) (Val string, Next int32) {
        let b = List[uint8]()
        var c = start
        while c < end {
            let word = w[c++]
            for var s = 0; s < 32; s += 8 {
                let v = uint8(word >> s)
                if v == 0 { return (Encoding.UTF8.GetString(b.ToArray()), c) }
                b.Add(v)
            }
        }
        throw Fail("SPIR-V string is unterminated")
    }
}
