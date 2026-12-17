package Goo

import System
import System.Collections.Generic
import System.Text

internal data struct LineBreakMap(Offsets []int32) {
  internal func CanBreak(utf16Offset int32) bool -> Array.BinarySearch(Offsets, utf16Offset) >= 0
}

internal enum TextSubLB {
  AI;
  AK;
  AL;
  AP;
  AS;
  B2;
  BA;
  BB;
  BK;
  CB;
  CJ;
  CL;
  CM;
  CP;
  CR;
  EB;
  EM;
  EX;
  GL;
  H2;
  H3;
  HL;
  HY;
  ID;
  IN;
  IS;
  JL;
  JT;
  JV;
  LF;
  NL;
  NS;
  NU;
  OP;
  PO;
  PR;
  QU;
  RI;
  SA;
  SG;
  SP;
  SY;
  VF;
  VI;
  WJ;
  XX;
  ZW;
  ZWJ;
}

private data struct LbScalar(End int32, Value int32, Original TextSubLB, Class TextSubLB,
  Context uint8, JoinedToPrior bool) { }

private func lbInSet(c TextSubLB, mask uint64) bool -> (mask & (1uL << int32(c))) != 0uL
private func lbHasCtx(s LbScalar, flag uint8) bool -> (s.Context & flag) != uint8(0)
private func lbIsEa(s LbScalar) bool -> lbHasCtx(s, UnicodeLineBreakContext.EastAsian)
private func lbIsBrahmic(s LbScalar) bool ->
  s.Class == TextSubLB.AK || s.Class == TextSubLB.AS || s.Value == 0x25CC

private func lbPostCbMask(l TextSubLB) uint64 -> switch l {
  case TextSubLB.BB: 0xFFFFFFFFFFFFuL
  case TextSubLB.AL, TextSubLB.HL: 0x000D81600044uL
  case TextSubLB.NU, TextSubLB.IS, TextSubLB.PO: 0x000081600044uL
  case TextSubLB.PR: 0x00009DF98044uL
  case TextSubLB.ID, TextSubLB.EB, TextSubLB.EM: 0x000481400040uL
  case TextSubLB.JL: 0x000495580040uL
  case TextSubLB.JV, TextSubLB.H2: 0x000499400040uL
  case TextSubLB.JT, TextSubLB.H3: 0x000489400040uL
  case TextSubLB.SY: 0x000081600040uL
  case _: 0x000081400040uL
}

private func buildLbAscii() []LbScalar {
  let t = [128]LbScalar
  for c in 0 ... 128 {
    let o = UnicodeLineBreakData.Classify(c)
    t[c] = LbScalar(0, c, o, lbResolveClass(o, c), UnicodeLineBreakContext.Classify(c), false)
  }
  return t
}

private func lbResolveClass(orig TextSubLB, value int32) TextSubLB -> switch orig {
  case TextSubLB.AI, TextSubLB.SG, TextSubLB.XX: TextSubLB.AL
  case TextSubLB.CJ: TextSubLB.NS
  case TextSubLB.SA: (UnicodeLineBreakContext.Classify(value)
    & UnicodeLineBreakContext.CombiningMark) != uint8(0) ? TextSubLB.CM : TextSubLB.AL
  case _: orig
}

private func lbCanBreak(s List[LbScalar], li int32) bool {
  let ri = li + 1
  if ri >= s.Count { return true }
  let (left, right) = (s[li], s[ri])
  let (l, r) = (left.Class, right.Class)
  if (l == TextSubLB.AL || l == TextSubLB.NU) && lbInSet(r, 0x030102422844uL) { return false }
  if left.Original == TextSubLB.CR && right.Original == TextSubLB.LF { return false }
  if lbInSet(left.Original, 0x000060004100uL) { return true }
  if lbInSet(right.Original, 0x000060004100uL) || r == TextSubLB.SP || r == TextSubLB.ZW { return false }
  var prior = li
  while prior >= 0 && s[prior].Class == TextSubLB.SP { prior-- }
  if prior >= 0 && s[prior].Class == TextSubLB.ZW { return true }
  if left.Original == TextSubLB.ZWJ || right.JoinedToPrior || l == TextSubLB.WJ || r == TextSubLB.WJ
    || l == TextSubLB.GL || (r == TextSubLB.GL && !lbInSet(l, 0x010000400040uL))
    || lbInSet(r, 0x020000022800uL) || (prior >= 0 && s[prior].Class == TextSubLB.OP) { return false }
  if prior >= 0 {
    let qi = lbBaseIdx(s, prior)
    if s[qi].Class == TextSubLB.QU && lbHasCtx(s[qi], UnicodeLineBreakContext.InitialQuote)
      && (qi == 0 || lbInSet(s[lbBaseIdx(s, qi - 1)].Class, 0x411260044100uL)) { return false }
  }
  if r == TextSubLB.QU && lbHasCtx(right, UnicodeLineBreakContext.FinalQuote)
    && (ri + 1 >= s.Count || lbInSet(s[ri + 1].Class, 0x531062066900uL)) { return false }
  if (r == TextSubLB.IS && !(l == TextSubLB.SP && ri + 1 < s.Count && s[ri + 1].Class == TextSubLB.NU))
    || (r == TextSubLB.NS && prior >= 0 && lbInSet(s[prior].Class, 0x2800uL))
    || (r == TextSubLB.B2 && prior >= 0 && s[prior].Class == TextSubLB.B2) { return false }
  if l == TextSubLB.SP { return true }
  let bi = lbBaseIdx(s, li)
  let bl = s[bi]
  if (r == TextSubLB.QU && (!lbHasCtx(right, UnicodeLineBreakContext.InitialQuote)
      || !lbIsEa(left) || ri + 1 >= s.Count || !lbIsEa(s[ri + 1])))
    || (bl.Class == TextSubLB.QU && (!lbHasCtx(bl, UnicodeLineBreakContext.FinalQuote)
      || !lbIsEa(right) || bi == 0 || !lbIsEa(s[lbBaseIdx(s, bi - 1)]))) { return false }
  if l == TextSubLB.CB || r == TextSubLB.CB { return true }
  if lbInSet(r, lbPostCbMask(l)) || lbIsNumPattern(s, li, l, r)
    || (r == TextSubLB.AL && (bl.Class == TextSubLB.HY || bl.Value == 0x2010)
      && (bi == 0 || lbInSet(s[lbBaseIdx(s, bi - 1)].Class, 0x410060044300uL)))
    || (li >= 1 && r != TextSubLB.HL && s[li - 1].Class == TextSubLB.HL
      && (l == TextSubLB.HY || (l == TextSubLB.BA && !lbIsEa(left))))
    || (bl.Class == TextSubLB.AP && lbIsBrahmic(right))
    || (lbIsBrahmic(bl) && (r == TextSubLB.VF || r == TextSubLB.VI))
    || (l == TextSubLB.VI && lbIsBrahmic(right) && bi > 0 && lbIsBrahmic(s[lbBaseIdx(s, bi - 1)]))
    || (lbIsBrahmic(bl) && lbIsBrahmic(right) && ri + 1 < s.Count && s[ri + 1].Class == TextSubLB.VF)
    || (r == TextSubLB.OP && (lbInSet(l, 0x00200004uL) || l == TextSubLB.NU) && !lbIsEa(right))
    || (l == TextSubLB.CP && (lbInSet(r, 0x00200004uL) || r == TextSubLB.NU) && !lbIsEa(left)) {
    return false
  }
  if l == TextSubLB.RI && r == TextSubLB.RI {
    var idx = li
    var odd = false
    while idx >= 0 && s[lbBaseIdx(s, idx)].Class == TextSubLB.RI {
      odd = !odd
      idx = lbBaseIdx(s, idx) - 1
    }
    if odd { return false }
  }
  return !(r == TextSubLB.EM && (l == TextSubLB.EB
    || lbHasCtx(left, UnicodeLineBreakContext.ExtendedPictographicUnassigned)))
}

private func lbIsNumPattern(s List[LbScalar], li int32, l TextSubLB, r TextSubLB) bool {
  if lbInSet(r, 0x000C00000000uL) || r == TextSubLB.NU {
    if r == TextSubLB.NU && lbInSet(l, 0x000C02400000uL) { return true }
    var c = r != TextSubLB.NU && lbInSet(l, 0x2800uL) ? li - 1 : li
    while c >= 0 && lbInSet(s[c].Class, 0x020002000000uL) { c-- }
    if c >= 0 && s[c].Class == TextSubLB.NU { return true }
  }
  let a = li + 2
  return lbInSet(l, 0x000C00000000uL) && r == TextSubLB.OP
    && ((a < s.Count && s[a].Class == TextSubLB.NU)
      || (a + 1 < s.Count && s[a].Class == TextSubLB.IS && s[a + 1].Class == TextSubLB.NU))
}

private func lbBaseIdx(s List[LbScalar], i int32) int32 {
  var c = i
  while c > 0 && s[c].JoinedToPrior { c-- }
  return c
}

internal class LineBreakOpportunities {
  shared {
    private let lbAsciiTable []LbScalar = buildLbAscii()
    @ThreadStatic
    private var scratch List[LbScalar]?

    internal func Resolve(text string) LineBreakMap {
      ArgumentNullException.ThrowIfNull(text)
      if text.Length == 0 { return LineBreakMap([]int32{0}) }
      let s = decode(text)
      let offsets = List[int32](s.Count)
      for i in 0 ... s.Count { if lbCanBreak(s, i) { offsets.Add(s[i].End) } }
      return LineBreakMap(offsets.ToArray())
    }

    internal func FillFlags(text string, flags []uint8, bitFlag uint8) {
      if text.Length == 0 { return }
      let s = decode(text)
      for i in 0 ... s.Count { if lbCanBreak(s, i) { flags[s[i].End] = flags[s[i].End] | bitFlag } }
    }

    private func decode(text string) List[LbScalar] {
      let len = text.Length
      let s = scratch ?? List[LbScalar](Math.Min(8192, Math.Max(64, len)))
      scratch = s
      s.Clear()
      if len <= 8192 && s.Capacity < len { s.Capacity = len }
      if Ascii.IsValid(text.AsSpan()) {
        for i in 0 ... len {
          let t = lbAsciiTable[int32(text[i])]
          s.Add(LbScalar(i + 1, t.Value, t.Original, t.Class, t.Context, false))
        }
        return s
      }
      var cur = 0
      while cur < len {
        let _ = Rune.DecodeFromUtf16(text.AsSpan(cur, len - cur), out var rune, out var cons)
        let orig = UnicodeLineBreakData.Classify(rune.Value)
        let join = (orig == TextSubLB.CM || orig == TextSubLB.ZWJ) && s.Count != 0
          && !lbInSet(s[s.Count - 1].Class, 0x410060004100uL)
        let eff = join ? s[s.Count - 1].Class
          : orig == TextSubLB.CM || orig == TextSubLB.ZWJ ? TextSubLB.AL : lbResolveClass(orig, rune.Value)
        let ctx = join ? s[s.Count - 1].Context : UnicodeLineBreakContext.Classify(rune.Value)
        s.Add(LbScalar(cur + cons, rune.Value, orig, eff, ctx, join))
        cur += cons
      }
      return s
    }
  }
}
