package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Selects how a Grid track determines its size.
public enum GridUnit {
  /// Sizes the track to fit its content between Minimum and Maximum.
  Auto;
  /// Reserves a fixed size in layout units, clamped to Minimum and Maximum.
  Fixed;
  /// Allocates a proportional share of remaining space above Minimum up to Maximum.
  Fraction;
  /// Sizes the track to the minimum intrinsic content size of its items.
  MinContent;
  /// Sizes the track to the maximum intrinsic content size of its items.
  MaxContent
}

/// Selects the primary auto-placement direction for Grid items without explicit coordinates.
public enum GridFlow {
  /// Places items left-to-right across each row before advancing to the next row.
  Row;
  /// Places items top-to-bottom down each column before advancing to the next column.
  Column
}

private func eqOpt[T any](a T, b T) bool -> EqualityComparer[T].Default.Equals(a, b)
private func badNum(v float64) bool -> !Double.IsFinite(v) || v < 0.0 || v > float64(Single.MaxValue)

/// Defines a single row or column track in a Grid layout.
public struct GridTrack : IEquatable[GridTrack] {
  /// Gets the track sizing rule. Defaults to Auto.
  public prop Unit GridUnit { get; internal init }
  /// Gets the fixed size in layout units or the positive fractional weight.
  public prop Value float64 { get; internal init }
  /// Gets the minimum track size in layout units. Defaults to zero.
  public prop Minimum float64 { get; internal init }
  /// Gets the optional maximum track size in layout units. Nil means unbounded.
  public prop Maximum float64? { get; internal init }

  /// Reports whether this track equals another.
  public func Equals(other GridTrack) bool ->
    Unit == other.Unit && Value.Equals(other.Value)
      && Minimum.Equals(other.Minimum) && eqOpt(Maximum, other.Maximum)

  /// Reports whether this track equals another object.
  public override func Equals(obj object?) bool -> if obj is GridTrack other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Unit), Value, Minimum, Maximum)

  internal func Validate(
    param string, minParam string? = nil, maxParam string? = nil, valueParam string? = nil
  ) {
    if !Enum.IsDefined(Unit) { throw ArgumentOutOfRangeException(param) }
    if badNum(Minimum) { throw ArgumentOutOfRangeException(minParam ?? param) }
    if let max = Maximum
      && (Double.IsNaN(max) || max < Minimum || (Double.IsFinite(max) && max > float64(Single.MaxValue))) {
      throw ArgumentOutOfRangeException(maxParam ?? param)
    }
    if Unit == GridUnit.Fraction ? (!Double.IsFinite(Value) || Value <= 0.0) : badNum(Value) {
      throw ArgumentOutOfRangeException(valueParam ?? param)
    }
  }

  shared {
    private func mk(u GridUnit, v float64, min float64, max float64?, param string) GridTrack {
      let t = GridTrack{ Unit: u, Value: v, Minimum: min, Maximum: max }
      t.Validate(param, "minimum", "maximum", param)
      return t
    }

    /// Creates an Auto track fitting content within optional bounds.
    public func Auto(minimum float64 = 0.0, maximum float64? = nil) GridTrack ->
      mk(GridUnit.Auto, 0.0, minimum, maximum, "minimum")
    /// Creates a Fixed-size track in layout units.
    public func Fixed(size float64) GridTrack -> mk(GridUnit.Fixed, size, 0.0, nil, "size")
    /// Creates a fractional track that shares remaining space proportionally by weight.
    public func Fr(weight float64 = 1.0, minimum float64 = 0.0, maximum float64? = nil) GridTrack ->
      mk(GridUnit.Fraction, weight, minimum, maximum, "weight")
    /// Creates a MinContent track sizing to items' minimum intrinsic size.
    public func MinContent(minimum float64 = 0.0, maximum float64? = nil) GridTrack ->
      mk(GridUnit.MinContent, 0.0, minimum, maximum, "minimum")
    /// Creates a MaxContent track sizing to items' unconstrained content size.
    public func MaxContent(minimum float64 = 0.0, maximum float64? = nil) GridTrack ->
      mk(GridUnit.MaxContent, 0.0, minimum, maximum, "minimum")

    /// Creates an array repeating one track count times.
    /// @param count The non-negative repetition count.
    /// @param track The track to repeat.
    /// @returns An array containing count copies of track.
    @OverloadResolutionPriority(2)
    public func Repeat(count int32, track GridTrack) []GridTrack {
      if count < 0 { throw ArgumentOutOfRangeException("count") }
      track.Validate("track")
      if count == 0 { return Array.Empty[GridTrack]() }
      let res = [count]GridTrack
      Array.Fill(res, track)
      return res
    }

    /// Creates an array repeating a span track pattern count times.
    /// @param count The non-negative repetition count.
    /// @param tracks The track pattern to repeat.
    /// @returns An array containing count repetitions of tracks.
    public func Repeat(count int32, tracks ...GridTrack) []GridTrack ->
      Repeat(count, Object.ReferenceEquals(tracks, nil) ? ReadOnlySpan[GridTrack].Empty : tracks.AsSpan())

    /// Creates an array repeating a span track pattern count times.
    /// @param count The non-negative repetition count.
    /// @param tracks The track pattern to repeat.
    /// @returns An array containing count repetitions of tracks.
    @OverloadResolutionPriority(1)
    public func Repeat(count int32, @ParamCollection tracks ReadOnlySpan[GridTrack]) []GridTrack {
      if count < 0 { throw ArgumentOutOfRangeException("count") }
      for i in 0 ... tracks.Length { tracks[i].Validate("tracks") }
      if count == 0 || tracks.Length == 0 { return Array.Empty[GridTrack]() }
      let total = int64(count) * int64(tracks.Length)
      if total > int64(Int32.MaxValue) { throw ArgumentOutOfRangeException("count") }
      let res = [int32(total)]GridTrack
      for r in 0 ... count { tracks.CopyTo(res.AsSpan(r * tracks.Length, tracks.Length)) }
      return res
    }
  }
}

/// Reports whether two grid tracks are equal.
public func (left GridTrack) operator == (right GridTrack) bool -> left.Equals(right)

/// Reports whether two grid tracks differ.
public func (left GridTrack) operator != (right GridTrack) bool -> !left.Equals(right)

/// Configures explicit cell placement, track spans, and per-cell alignment for a Grid child.
public struct GridPlacement : IEquatable[GridPlacement] {
  /// Gets or sets the optional zero-based starting column index.
  public prop Column int32? { get; init }
  /// Gets or sets the optional zero-based starting row index.
  public prop Row int32? { get; init }
  /// Gets or sets the number of columns spanned. Nil resolves to 1.
  public prop ColumnSpan int32? { get; init }
  /// Gets or sets the number of rows spanned. Nil resolves to 1.
  public prop RowSpan int32? { get; init }
  /// Gets or sets the horizontal alignment override, or nil to inherit Grid.HorizontalAlign.
  public prop HorizontalAlign LayoutAlign? { get; init }
  /// Gets or sets the vertical alignment override, or nil to inherit Grid.VerticalAlign.
  public prop VerticalAlign LayoutAlign? { get; init }

  /// Initializes a GridPlacement with optional coordinates, spans, and alignment.
  public init(
    column int32? = nil, row int32? = nil, columnSpan int32? = nil, rowSpan int32? = nil,
    horizontalAlign LayoutAlign? = nil, verticalAlign LayoutAlign? = nil
  ) {
    Column = column
    Row = row
    ColumnSpan = columnSpan
    RowSpan = rowSpan
    HorizontalAlign = horizontalAlign
    VerticalAlign = verticalAlign
  }

  /// Reports whether this placement equals another.
  public func Equals(other GridPlacement) bool ->
    eqOpt(Column, other.Column) && eqOpt(Row, other.Row)
      && eqOpt(ColumnSpan, other.ColumnSpan) && eqOpt(RowSpan, other.RowSpan)
      && eqOpt(HorizontalAlign, other.HorizontalAlign) && eqOpt(VerticalAlign, other.VerticalAlign)

  /// Reports whether this placement equals another object.
  public override func Equals(obj object?) bool ->
    if obj is GridPlacement other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Column, Row, ColumnSpan, RowSpan, HorizontalAlign, VerticalAlign)
}

/// Reports whether two grid placements are equal.
public func (left GridPlacement) operator == (right GridPlacement) bool -> left.Equals(right)

/// Reports whether two grid placements differ.
public func (left GridPlacement) operator != (right GridPlacement) bool -> !left.Equals(right)

internal data struct GridTrackList(
  Explicit ([]GridTrack)? = nil, Auto GridTrack = default(GridTrack),
  RepeatCount int32 = 0, RepeatTrack GridTrack = default(GridTrack)) {
  internal prop ExplicitCount int32 { get -> RepeatCount > 0 ? RepeatCount : (Explicit?.Length ?? 0) }
  internal func At(i int32) GridTrack ->
    RepeatCount > 0 ? (i < RepeatCount ? RepeatTrack : Auto)
      : (Explicit != nil && i < Explicit.Length ? Explicit[i] : Auto)
}

internal struct GridResolvedItem {
  internal var ChildIndex int32
  internal var Column int32
  internal var Row int32
  internal var ColumnSpan int32
  internal var RowSpan int32
  internal var HAlign LayoutAlign
  internal var VAlign LayoutAlign
  internal var Kind uint8 // 0:Explicit 1:LockedMajor 2:LockedMinor 3:Auto
}

internal data struct GridSolveCache(
  Valid bool = false, Version int64 = 0L, Frame uint64 = 0uL, Available LayoutSize = default(LayoutSize),
  Desired LayoutSize = default(LayoutSize), ColGap float64 = 0.0, RowGap float64 = 0.0,
  ItemCount int32 = 0, CollapseEmptyCols bool = false, NeedsHeight bool = false)

internal sealed class GridScratch {
  internal const MaxOccupancyCells int64 = 16777216L

  internal var Items []GridResolvedItem = Array.Empty[GridResolvedItem]()
  internal var Order []int32 = Array.Empty[int32]()
  internal var ColSizes []float64 = Array.Empty[float64]()
  internal var RowSizes []float64 = Array.Empty[float64]()
  internal var ColOffsets []float64 = Array.Empty[float64]()
  internal var RowOffsets []float64 = Array.Empty[float64]()
  internal var MinSizes []float64 = Array.Empty[float64]()
  internal var ColActive []bool = Array.Empty[bool]()
  internal var Occupied []uint64 = Array.Empty[uint64]()
  internal var Stride int32
  internal var Cap int32
  internal var Words int32
  internal var Cache GridSolveCache

  internal func Ensure[T any](ref arr []T, count int32) []T {
    if arr.Length < count { arr = [Math.Max(count, arr.Length * 2)]T }
    return arr
  }

  internal func EnsureOccupied(cells int64, keep int32) int32 {
    if cells < 0L || cells > MaxOccupancyCells {
      throw InvalidOperationException("Grid placement exceeded supported occupancy bounds.")
    }
    let need = int32((cells + 63L) >> 6)
    if Occupied.Length < need {
      let next = [Math.Max(need, Math.Max(8, Occupied.Length * 2))]uint64
      if keep > 0 { Array.Copy(Occupied, next, Math.Min(keep, Occupied.Length)) }
      Occupied = next
    } else if need > keep { Array.Clear(Occupied, keep, need - keep) }
    return need
  }

  internal func InitOcc(cap int32, stride int32) {
    Cap = cap
    Stride = stride
    Words = EnsureOccupied(int64(cap) * int64(stride), 0)
  }

  internal func IsOccupied(idx int64) bool -> (Occupied[int32(idx >> 6)] & (1uL << int32(idx & 63L))) != 0uL
  internal func SetOccupied(idx int64) { Occupied[int32(idx >> 6)] |= 1uL << int32(idx & 63L) }

  internal func Fits(maj int32, min int32, majSpan int32, minSpan int32) bool {
    if min + minSpan > Stride { return false }
    for r in maj ... Math.Min(Cap, maj + majSpan) {
      let b = int64(r) * int64(Stride)
      for c in min ... min + minSpan { if IsOccupied(b + int64(c)) { return false } }
    }
    return true
  }

  internal func Mark(it GridResolvedItem, actualMaj int32) int32 {
    let need = Grid.CheckedEnd(it.Row, it.RowSpan)
    if need > Cap {
      Cap = int32(Math.Min(Math.Max(int64(need), int64(Cap) * 2L), MaxOccupancyCells))
      Words = EnsureOccupied(int64(Cap) * int64(Stride), Words)
    }
    for r in it.Row ... need {
      let b = int64(r) * int64(Stride)
      for c in it.Column ... it.Column + it.ColumnSpan { SetOccupied(b + int64(c)) }
    }
    return Math.Max(actualMaj, need)
  }

  internal func GrowStride(newS int32) {
    let oldS = Stride
    Words = EnsureOccupied(int64(Cap) * int64(newS), Words)
    for ri in 0 ... Cap {
      let r = Cap - 1 - ri
      for ci in 0 ... oldS {
        let c = oldS - 1 - ci
        let bit = int64(r) * int64(oldS) + int64(c)
        if !IsOccupied(bit) { continue }
        Occupied[int32(bit >> 6)] &= ~(1uL << int32(bit & 63L))
        SetOccupied(int64(r) * int64(newS) + int64(c))
      }
    }
    Stride = newS
  }
}

/// Arranges children into a two-dimensional grid of columns and rows with auto-placement and spans.
public class Grid : LayoutAlgorithm, IEquatable[Grid] {
  private const Epsilon float64 = 0.001

  shared {
    private let placementKey LayoutKey[GridPlacement] = LayoutKey[GridPlacement]()

    /// Identifies the per-child GridPlacement trait.
    public prop Placement LayoutKey[GridPlacement] { get -> placementKey }

    internal func CheckedEnd(start int32, span int32) int32 {
      let sum = int64(start) + int64(span)
      if sum > GridScratch.MaxOccupancyCells || sum > int64(Int32.MaxValue) {
        throw InvalidOperationException("Grid placement coordinate overflowed supported bounds.")
      }
      return int32(sum)
    }

    private func chkMin(v int32?, min int32, name string) {
      if let x = v && x < min { throw ArgumentOutOfRangeException(name) }
    }

    private func chkT(t GridTrack, name string) GridTrack {
      t.Validate(name)
      return t
    }

    private func copyList(src IReadOnlyList[GridTrack]?, name string) []GridTrack {
      if src == nil || src.Count == 0 { return Array.Empty[GridTrack]() }
      let res = [src.Count]GridTrack
      for i in 0 ... src.Count { res[i] = chkT(src[i], name) }
      return res
    }

    private func autoRepeat(mode uint8, minColW float64, track GridTrack?) Grid {
      if badNum(minColW) || minColW == 0.0 { throw ArgumentOutOfRangeException("minColumnWidth") }
      let g = Grid()
      g.autoRepeatMode = mode
      g.autoMinColumnWidth = minColW
      g.autoRepeatTrack = if let t = track { chkT(t, "track") } else { GridTrack.Fr(1.0, minimum: minColW) }
      return g
    }

    /// Creates a responsive Grid that auto-fills columns of at least minColumnWidth.
    public func AutoFill(minColumnWidth float64, track GridTrack? = nil) Grid ->
      autoRepeat(uint8(1), minColumnWidth, track)

    /// Creates a responsive Grid that auto-fits columns and collapses unused trailing tracks.
    public func AutoFit(minColumnWidth float64, track GridTrack? = nil) Grid ->
      autoRepeat(uint8(2), minColumnWidth, track)

    /// Merges explicit coordinates, spans, or alignment onto a child blob and returns it.
    public func Place[TBlob Blob](
      child TBlob, column int32? = nil, row int32? = nil, columnSpan int32? = nil, rowSpan int32? = nil,
      horizontal LayoutAlign? = nil, vertical LayoutAlign? = nil
    ) TBlob {
      if child == nil { throw ArgumentNullException("child") }
      chkMin(column, 0, "column")
      chkMin(row, 0, "row")
      chkMin(columnSpan, 1, "columnSpan")
      chkMin(rowSpan, 1, "rowSpan")
      if let h = horizontal { Overlay.CheckAlign(h, "horizontal") }
      if let v = vertical { Overlay.CheckAlign(v, "vertical") }
      let ex = Placement.Get(child)
      return Placement.Set(child, GridPlacement{
        Column: column ?? ex.Column, Row: row ?? ex.Row,
        ColumnSpan: columnSpan ?? ex.ColumnSpan, RowSpan: rowSpan ?? ex.RowSpan,
        HorizontalAlign: horizontal ?? ex.HorizontalAlign, VerticalAlign: vertical ?? ex.VerticalAlign
      })
    }

    /// Merges column and row spans onto a child blob while preserving existing placement and returns it.
    public func Span[TBlob Blob](child TBlob, columns int32? = nil, rows int32? = nil) TBlob ->
      Place(child, columnSpan: columns, rowSpan: rows)

    /// Updates cell alignment on a child blob while preserving existing placement coordinates and spans.
    public func Align[TBlob Blob](
      child TBlob, horizontal LayoutAlign? = nil, vertical LayoutAlign? = nil
    ) TBlob -> Place(child, horizontal: horizontal, vertical: vertical)
  }

  private var columns []GridTrack = Array.Empty[GridTrack]()
  private var rows []GridTrack = Array.Empty[GridTrack]()
  private var columnsView IReadOnlyList[GridTrack] = Array.AsReadOnly(Array.Empty[GridTrack]())
  private var rowsView IReadOnlyList[GridTrack] = Array.AsReadOnly(Array.Empty[GridTrack]())
  private var autoColumns GridTrack = GridTrack.Auto()
  private var autoRows GridTrack = GridTrack.Auto()
  private var flow GridFlow = GridFlow.Row
  private var dense bool
  private var hAlign LayoutAlign = LayoutAlign.Stretch
  private var vAlign LayoutAlign = LayoutAlign.Stretch
  private var autoRepeatMode uint8 // 0:None 1:Fill 2:Fit
  private var autoMinColumnWidth float64
  private var autoRepeatTrack GridTrack

  private func setT(
    src IReadOnlyList[GridTrack]?, name string, ref arr []GridTrack, ref view IReadOnlyList[GridTrack]
  ) {
    arr = copyList(src, name)
    view = Array.AsReadOnly(arr)
  }

  /// Gets or sets the explicit column track definitions.
  public prop Columns IReadOnlyList[GridTrack] {
    get -> columnsView init -> setT(value, "Columns", ref columns, ref columnsView)
  }
  /// Gets or sets the explicit row track definitions.
  public prop Rows IReadOnlyList[GridTrack] {
    get -> rowsView init -> setT(value, "Rows", ref rows, ref rowsView)
  }
  /// Gets or sets the sizing rule for implicit columns. Defaults to Auto.
  public prop AutoColumns GridTrack { get -> autoColumns init -> autoColumns = chkT(value, "AutoColumns") }
  /// Gets or sets the sizing rule for implicit rows. Defaults to Auto.
  public prop AutoRows GridTrack { get -> autoRows init -> autoRows = chkT(value, "AutoRows") }
  /// Gets or sets the auto-placement direction. Defaults to Row.
  public prop Flow GridFlow {
    get -> flow init {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Flow") }
      flow = value
    }
  }
  /// Gets or sets whether auto-placement backfills earlier holes. Defaults to false.
  public prop Dense bool { get -> dense init -> dense = value }
  /// Gets or sets the default horizontal cell alignment. Defaults to Stretch.
  public prop HorizontalAlign LayoutAlign {
    get -> hAlign init -> hAlign = Overlay.CheckAlign(value, "HorizontalAlign")
  }
  /// Gets or sets the default vertical cell alignment. Defaults to Stretch.
  public prop VerticalAlign LayoutAlign {
    get -> vAlign init -> vAlign = Overlay.CheckAlign(value, "VerticalAlign")
  }

  /// Initializes a Grid layout with default settings.
  public init() { }

  /// Initializes a Grid layout with explicit column tracks.
  public init(columns ...GridTrack) { setT(columns, "columns", ref this.columns, ref columnsView) }

  /// Initializes a Grid layout with explicit column tracks from a span.
  /// @param columns The explicit column track definitions.
  public init(@ParamCollection columns ReadOnlySpan[GridTrack]) {
    if columns.Length == 0 { return }
    let res = [columns.Length]GridTrack
    for i in 0 ... columns.Length { res[i] = chkT(columns[i], "columns") }
    this.columns = res
    columnsView = Array.AsReadOnly(res)
  }

  /// Initializes a Grid layout with explicit column and optional row tracks.
  public init(columns IReadOnlyList[GridTrack], rows IReadOnlyList[GridTrack]? = nil) {
    setT(columns, "columns", ref this.columns, ref columnsView)
    setT(rows, "rows", ref this.rows, ref rowsView)
  }

  private func buildTracks(isCol bool, availW float64, colGap float64) GridTrackList {
    if !isCol { return GridTrackList(rows, autoRows) }
    if autoRepeatMode == uint8(0) { return GridTrackList(columns, autoColumns) }
    let rep = Double.IsFinite(availW)
      ? Math.Max(1, int32(Math.Floor((availW + colGap + Epsilon) / (autoMinColumnWidth + colGap)))) : 1
    return GridTrackList(columns, autoColumns, rep, autoRepeatTrack)
  }

  private func placeItems(
    ctx LayoutContext, sc GridScratch, expCols int32, expRows int32,
    out itemCount int32, out colCount int32, out rowCount int32) {
    let n = ctx.ChildCount
    sc.Ensure(ref sc.Items, n)
    sc.Ensure(ref sc.Order, n)
    itemCount = 0
    let rf = flow == GridFlow.Row
    var (stride, maxMaj) = (Math.Max(1, rf ? expCols : expRows), rf ? expRows : expCols)
    for i in 0 ... n {
      if ctx.ChildDisplay(i) == Display.None { continue }
      let p = ctx.GetChildTrait(i, Placement)
      let (cs, rs) = (p.ColumnSpan ?? 1, p.RowSpan ?? 1)
      if cs < 1 || rs < 1 { throw ArgumentOutOfRangeException("GridPlacement") }
      chkMin(p.Column, 0, "GridPlacement.Column")
      chkMin(p.Row, 0, "GridPlacement.Row")
      let (majO, minO) = rf ? (p.Row, p.Column) : (p.Column, p.Row)
      let (majS, minS) = rf ? (rs, cs) : (cs, rs)
      stride = Math.Max(stride, if let m = minO { CheckedEnd(m, minS) } else { minS })
      if let m = majO { maxMaj = Math.Max(maxMaj, CheckedEnd(m, majS)) }
      let kind = uint8(majO != nil && minO != nil ? 0 : majO != nil ? 1 : minO != nil ? 2 : 3)
      sc.Items[itemCount++] = GridResolvedItem{
        ChildIndex: i, Column: minO ?? 0, Row: majO ?? 0, ColumnSpan: minS, RowSpan: majS,
        HAlign: Overlay.CheckAlign(p.HorizontalAlign ?? hAlign, "GridPlacement"),
        VAlign: Overlay.CheckAlign(p.VerticalAlign ?? vAlign, "GridPlacement"), Kind: kind
      }
    }
    if itemCount == 0 {
      colCount = expCols
      rowCount = expRows
      return
    }
    sc.InitOcc(Math.Max(1, maxMaj), stride)
    var actualMaj = maxMaj
    for idx in 0 ... itemCount {
      if sc.Items[idx].Kind == uint8(0) { actualMaj = sc.Mark(sc.Items[idx], actualMaj) }
    }
    for idx in 0 ... itemCount {
      let it = sc.Items[idx]
      if it.Kind != uint8(1) { continue }
      var min = 0
      while min + it.ColumnSpan <= sc.Stride && !sc.Fits(it.Row, min, it.RowSpan, it.ColumnSpan) { min++ }
      let need = CheckedEnd(min, it.ColumnSpan)
      if need > sc.Stride { sc.GrowStride(need) }
      sc.Items[idx].Column = min
      actualMaj = sc.Mark(sc.Items[idx], actualMaj)
    }
    var (curMaj, curMin) = (0, 0)
    for idx in 0 ... itemCount {
      let it = sc.Items[idx]
      if it.Kind < uint8(2) { continue }
      let locked = it.Kind == uint8(2)
      var (maj, min) = (dense ? 0 : curMaj, locked ? it.Column : (dense ? 0 : curMin))
      if locked && !dense && min < curMin { maj++ }
      while !sc.Fits(maj, min, it.RowSpan, it.ColumnSpan) {
        if locked { maj++ }
        else if min + 1 + it.ColumnSpan > sc.Stride {
          maj++
          min = 0
        } else { min++ }
      }
      sc.Items[idx].Row = maj
      sc.Items[idx].Column = min
      actualMaj = sc.Mark(sc.Items[idx], actualMaj)
      if !dense {
        curMaj = maj
        curMin = min + it.ColumnSpan
        if curMin >= sc.Stride {
          curMaj++
          curMin = 0
        }
      }
    }
    if !rf {
      for idx in 0 ... itemCount {
        let it = sc.Items[idx]
        sc.Items[idx] = GridResolvedItem{
          ChildIndex: it.ChildIndex, Column: it.Row, Row: it.Column,
          ColumnSpan: it.RowSpan, RowSpan: it.ColumnSpan, HAlign: it.HAlign, VAlign: it.VAlign
        }
      }
    }
    colCount = rf ? sc.Stride : Math.Max(1, actualMaj)
    rowCount = rf ? Math.Max(1, actualMaj) : sc.Stride
  }

  private func spanOf(sc GridScratch, i int32, isCol bool) int32 ->
    isCol ? sc.Items[i].ColumnSpan : sc.Items[i].RowSpan

  private func sortOrder(sc GridScratch, count int32, isCol bool) {
    var multi = false
    for i in 0 ... count {
      sc.Order[i] = i
      if spanOf(sc, i, isCol) > 1 { multi = true }
    }
    if !multi { return }
    for i in 1 ... count {
      let key = sc.Order[i]
      let ks = spanOf(sc, key, isCol)
      var j = i - 1
      while j >= 0 && spanOf(sc, sc.Order[j], isCol) > ks {
        sc.Order[j + 1] = sc.Order[j]
        j--
      }
      sc.Order[j + 1] = key
    }
  }

  private func maxOf(t GridTrack) float64 -> t.Maximum ?? Double.PositiveInfinity
  private func isActive(flags ([]bool)?, i int32) bool -> flags == nil || flags[i]
  private func capOf(caps ([]float64)?, i int32, t GridTrack) float64 -> caps != nil ? caps[i] : maxOf(t)
  private func isGrowUnit(t GridTrack, intrFr bool) bool -> t.Unit != GridUnit.Fixed && (intrFr || t.Unit != GridUnit.Fraction)

  private func hasUnit(in tracks GridTrackList, start int32, count int32, unit GridUnit) bool {
    for i in start ... start + count { if tracks.At(i).Unit == unit { return true } }
    return false
  }

  private func allMinContent(in tracks GridTrackList, sizes []float64, start int32, count int32) bool {
    var anyMin = false
    for i in start ... start + count {
      let t = tracks.At(i)
      if t.Unit == GridUnit.MinContent { anyMin = true }
      else if sizes[i] < maxOf(t) && isGrowUnit(t, true) { return false }
    }
    return anyMin
  }

  private func fillMatch(t GridTrack, mode int32, intrFr bool) bool -> mode == 0 ? t.Unit == GridUnit.MinContent
    : mode == 1 ? isGrowUnit(t, intrFr) : t.Unit == (mode == 2 ? GridUnit.Auto : GridUnit.Fraction)

  private func fillRoom(
    flags ([]bool)?, caps ([]float64)?, target []float64, i int32, t GridTrack, mode int32, intrFr bool
  ) float64 -> isActive(flags, i) && fillMatch(t, mode, intrFr) ? capOf(caps, i, t) - target[i] : 0.0

  private func waterFill(
    in tracks GridTrackList, target []float64, caps ([]float64)?, start int32, count int32,
    ref rem float64, mode int32, intrFr bool, flags ([]bool)?) {
    let (end, isFr) = (start + count, mode == 3)
    for _ in 0 ... count {
      if rem <= Epsilon { break }
      var (maxW, totW) = (isFr ? 0.0 : 1.0, 0.0)
      for i in start ... end {
        let t = tracks.At(i)
        if fillRoom(flags, caps, target, i, t, mode, intrFr) <= 0.0 { continue }
        if isFr { maxW = Math.Max(maxW, t.Value) } else { totW += 1.0 }
      }
      if isFr {
        if maxW <= 0.0 { break }
        for i in start ... end {
          let t = tracks.At(i)
          if fillRoom(flags, caps, target, i, t, mode, intrFr) > 0.0 { totW += t.Value / maxW }
        }
      }
      if totW <= 0.0 { break }
      var added = 0.0
      for i in start ... end {
        let t = tracks.At(i)
        let room = fillRoom(flags, caps, target, i, t, mode, intrFr)
        if room <= 0.0 { continue }
        let d = Math.Min(rem * (isFr ? t.Value / maxW : 1.0) / totW, room)
        target[i] += d
        added += d
      }
      if added <= 0.0 { break }
      rem -= added
    }
  }

  private func growSpan(
    in tracks GridTrackList, sizes []float64, start int32, count int32,
    desired float64, gap float64, intrFr bool) {
    if count == 1 {
      let t = tracks.At(start)
      if isGrowUnit(t, intrFr) && desired > sizes[start] { sizes[start] = Math.Min(desired, maxOf(t)) }
      return
    }
    var rem = desired - spanSize(sizes, start, count, gap)
    if rem <= Epsilon { return }
    waterFill(in tracks, sizes, nil, start, count, ref rem, 0, intrFr, nil)
    if rem > Epsilon { waterFill(in tracks, sizes, nil, start, count, ref rem, 1, intrFr, nil) }
  }

  private func resolveTracks(
    isCol bool, ctx LayoutContext, sc GridScratch, in tracks GridTrackList,
    itemCount int32, count int32, avail float64, gap float64, colGap float64, collapse bool) float64 {
    if count <= 0 { return 0.0 }
    let sizes = isCol ? sc.Ensure(ref sc.ColSizes, count) : sc.Ensure(ref sc.RowSizes, count)
    let offsets = isCol ? sc.Ensure(ref sc.ColOffsets, count) : sc.Ensure(ref sc.RowOffsets, count)
    var flags ([]bool)? = nil
    if isCol && collapse {
      let f = sc.Ensure(ref sc.ColActive, count)
      Array.Clear(f, 0, count)
      for idx in 0 ... itemCount {
        let it = sc.Items[idx]
        for c in it.Column ... it.Column + it.ColumnSpan { f[c] = true }
      }
      for c in tracks.RepeatCount ... count { f[c] = true }
      flags = f
    }
    for i in 0 ... count {
      let t = tracks.At(i)
      sizes[i] = !isActive(flags, i) ? 0.0
        : (t.Unit == GridUnit.Fixed ? Math.Clamp(t.Value, t.Minimum, maxOf(t)) : t.Minimum)
    }
    let finite = Double.IsFinite(avail)
    if itemCount > 0 {
      sortOrder(sc, itemCount, isCol)
      for oi in 0 ... itemCount {
        let it = sc.Items[sc.Order[oi]]
        let (start, span) = isCol ? (it.Column, it.ColumnSpan) : (it.Row, it.RowSpan)
        if finite && hasUnit(in tracks, start, span, GridUnit.Fraction) { continue }
        let ac = isCol && ctx.State.WidthMode == FlexMeasureMode.MinContent || allMinContent(in tracks, sizes, start, span)
          ? LayoutConstraint.MinContent : LayoutConstraint.Unbounded
        let wc = if isCol { ac } else {
          let cw = spanExtent(sc.ColSizes, sc.ColOffsets, it.Column, it.ColumnSpan, colGap, collapse)
          Overlay.SlotConstraint(ctx.State.Children[it.ChildIndex].Node, it.HAlign, it.VAlign, true, cw)
        }
        let m = ctx.MeasureChild(it.ChildIndex, wc, isCol ? LayoutConstraint.Unbounded : ac)
        growSpan(in tracks, sizes, start, span, isCol ? m.Width : m.Height, gap, !finite)
      }
      if isCol && finite { shrinkAutoCols(ctx, sc, in tracks, sizes, itemCount, count, avail, gap, flags) }
    }
    if finite {
      var rem = avail - computeExtent(sizes, count, gap, flags, nil)
      waterFill(in tracks, sizes, nil, 0, count, ref rem, 3, false, flags)
    } else { scaleIntrinsicFr(in tracks, sizes, count, flags) }
    return computeExtent(sizes, count, gap, flags, offsets)
  }

  private func shrinkAutoCols(
    ctx LayoutContext, sc GridScratch, in tracks GridTrackList, sizes []float64,
    itemCount int32, colCount int32, availW float64, colGap float64, flags ([]bool)?) {
    let over = computeExtent(sizes, colCount, colGap, flags, nil) - availW
    if over <= Epsilon { return }
    let minS = sc.Ensure(ref sc.MinSizes, colCount)
    var anyAuto = false
    for i in 0 ... colCount {
      let t = tracks.At(i)
      let isA = t.Unit == GridUnit.Auto && isActive(flags, i)
      if isA { anyAuto = true }
      minS[i] = isA ? t.Minimum : sizes[i]
    }
    if !anyAuto { return }
    for oi in 0 ... itemCount {
      let it = sc.Items[sc.Order[oi]]
      if hasUnit(in tracks, it.Column, it.ColumnSpan, GridUnit.Fraction)
        || !hasUnit(in tracks, it.Column, it.ColumnSpan, GridUnit.Auto) { continue }
      let minW = ctx.MeasureChild(it.ChildIndex, LayoutConstraint.MinContent, LayoutConstraint.Unbounded).Width
      if it.ColumnSpan == 1 { minS[it.Column] = Math.Max(minS[it.Column], Math.Min(minW, sizes[it.Column])) }
      else {
        var def = minW - spanSize(minS, it.Column, it.ColumnSpan, colGap)
        waterFill(in tracks, minS, sizes, it.Column, it.ColumnSpan, ref def, 2, false, nil)
      }
    }
    var slack = 0.0
    for i in 0 ... colCount { if sizes[i] > minS[i] { slack += sizes[i] - minS[i] } }
    if slack <= Epsilon { return }
    let ratio = Math.Min(1.0, over / slack)
    for i in 0 ... colCount { if sizes[i] > minS[i] { sizes[i] -= (sizes[i] - minS[i]) * ratio } }
  }

  private func scaleIntrinsicFr(in tracks GridTrackList, sizes []float64, count int32, flags ([]bool)?) {
    var flex = 0.0
    for i in 0 ... count {
      let t = tracks.At(i)
      if isActive(flags, i) && t.Unit == GridUnit.Fraction && t.Value > 0.0 {
        flex = Math.Max(flex, sizes[i] / t.Value)
      }
    }
    if flex <= 0.0 { return }
    for i in 0 ... count {
      let t = tracks.At(i)
      if isActive(flags, i) && t.Unit == GridUnit.Fraction {
        sizes[i] = Math.Clamp(Math.Max(sizes[i], flex * t.Value), t.Minimum, maxOf(t))
      }
    }
  }

  private func spanSize(sizes []float64, start int32, count int32, gap float64) float64 {
    var total = count > 1 ? float64(count - 1) * gap : 0.0
    for i in start ... start + count { total += sizes[i] }
    return total
  }

  private func computeExtent(
    sizes []float64, count int32, gap float64, flags ([]bool)?, offsets ([]float64)?) float64 {
    var (cur, seen) = (0.0, false)
    for i in 0 ... count {
      let act = isActive(flags, i)
      if act && seen { cur += gap }
      if offsets != nil { offsets[i] = cur }
      if act {
        cur += sizes[i]
        seen = true
      }
    }
    return cur
  }

  private func spanExtent(
    sizes []float64, offsets []float64, start int32, count int32, gap float64, useOff bool) float64 ->
    count <= 0 ? 0.0 : count == 1 ? sizes[start]
      : useOff ? offsets[start + count - 1] - offsets[start] + sizes[start + count - 1]
      : spanSize(sizes, start, count, gap)

  /// Sizes the tracks to the content where that fits and the container has no size of its own.
  /// There a fraction does not take all the space, and avail becomes infinite.
  private func fitTracks(
    isCol bool, ctx LayoutContext, sc GridScratch, in tracks GridTrackList,
    itemCount int32, count int32, ref avail float64, gap float64, colGap float64, collapse bool) float64 {
    let mode = isCol ? ctx.State.WidthMode : ctx.State.HeightMode
    let minimum = mode == FlexMeasureMode.MinContent
    if minimum || mode == FlexMeasureMode.AtMost && hasUnit(in tracks, 0, count, GridUnit.Fraction) {
      let size = resolveTracks(isCol, ctx, sc, in tracks, itemCount, count, Double.PositiveInfinity, gap, colGap, collapse)
      if minimum || size <= avail {
        avail = Double.PositiveInfinity
        return size
      }
    }
    return resolveTracks(isCol, ctx, sc, in tracks, itemCount, count, avail, gap, colGap, collapse)
  }

  private func solveLayout(ctx LayoutContext, sc GridScratch, avail LayoutSize) GridSolveCache {
    let (cg, rg, col) = (ctx.ColumnGap, ctx.RowGap, autoRepeatMode == uint8(2))
    let (ct, rt) = (buildTracks(true, avail.Width, cg), buildTracks(false, avail.Height, rg))
    placeItems(ctx, sc, ct.ExplicitCount, rt.ExplicitCount, out var ic, out var cc, out var rc)
    var (w, h) = (avail.Width, avail.Height)
    let tw = fitTracks(true, ctx, sc, in ct, ic, cc, ref w, cg, cg, col)
    let th = fitTracks(false, ctx, sc, in rt, ic, rc, ref h, rg, cg, col)
    let needsHeight = hasUnit(in rt, 0, rc, GridUnit.Fraction)
    sc.Cache = GridSolveCache(!ctx.State.Partial && Double.IsFinite(w) && (Double.IsFinite(h) || !needsHeight),
      ctx.State.Version, ctx.State.ActiveFrame, avail, LayoutSize(tw, th), cg, rg, ic, col, needsHeight)
    return sc.Cache
  }

  func (LayoutAlgorithm) Measure(context LayoutContext, available LayoutSize) LayoutSize ->
    context.ChildCount == 0 && columns.Length == 0 && rows.Length == 0
      && autoRepeatMode != uint8(1) ? LayoutSize{}
      : solveLayout(context, context.Scratch[GridScratch](), available).Desired

  func (LayoutAlgorithm) Arrange(context LayoutContext, finalSize LayoutSize) {
    if context.ChildCount == 0 { return }
    let sc = context.Scratch[GridScratch]()
    let cg = context.ColumnGap
    let rg = context.RowGap
    var s = sc.Cache
    if !(s.Valid && s.Version == context.Version && s.Frame == context.State.ActiveFrame
      && s.Available.Width == finalSize.Width && (!s.NeedsHeight || s.Available.Height == finalSize.Height)
      && s.ColGap == cg && s.RowGap == rg) {
      s = solveLayout(context, sc, finalSize)
      context.State.ForgetMeasurements()
    }
    if s.ItemCount == 0 { return }
    let rtl = context.Direction == Direction.RightToLeft
    let mirrorW = rtl ? Math.Max(finalSize.Width, s.Desired.Width) : 0.0
    for cur in 0 ... s.ItemCount {
      let it = sc.Items[cur]
      let cw = spanExtent(sc.ColSizes, sc.ColOffsets, it.Column, it.ColumnSpan, cg, s.CollapseEmptyCols)
      let ch = spanExtent(sc.RowSizes, sc.RowOffsets, it.Row, it.RowSpan, rg, false)
      let rx = sc.ColOffsets[it.Column]
      context.ArrangeChild(it.ChildIndex, ElementRect{
        X: rtl ? mirrorW - rx - cw : rx, Y: sc.RowOffsets[it.Row], Width: cw, Height: ch
      }, it.HAlign, it.VAlign)
    }
  }

  /// Determines whether this Grid has the same configuration as another Grid.
  public func Equals(other Grid?) bool ->
    other != nil && flow == other.flow && dense == other.dense
      && hAlign == other.hAlign && vAlign == other.vAlign
      && autoColumns.Equals(other.autoColumns) && autoRows.Equals(other.autoRows)
      && autoRepeatMode == other.autoRepeatMode && autoMinColumnWidth == other.autoMinColumnWidth
      && autoRepeatTrack.Equals(other.autoRepeatTrack)
      && ReadOnlySpan[GridTrack](columns).SequenceEqual(other.columns)
      && ReadOnlySpan[GridTrack](rows).SequenceEqual(other.rows)

  /// Determines whether this Grid equals another object.
  public override func Equals(obj object?) bool -> Equals(obj as Grid?)

  /// Computes a hash code from the Grid configuration.
  public override func GetHashCode() int32 {
    var h = HashCode()
    h.Add(HashCode.Combine(
      flow, dense, hAlign, vAlign, autoColumns, autoRows, autoRepeatMode, autoMinColumnWidth
    ))
    h.Add(autoRepeatTrack)
    for i in 0 ... columns.Length { h.Add(columns[i]) }
    for i in 0 ... rows.Length { h.Add(rows[i]) }
    return h.ToHashCode()
  }
}

/// Checks whether two Grid configurations are equal.
public func (left Grid?) operator == (right Grid?) bool ->
  Object.ReferenceEquals(left, right) || (left != nil && left.Equals(right))

/// Checks whether two Grid configurations differ.
public func (left Grid?) operator != (right Grid?) bool -> !(left == right)
