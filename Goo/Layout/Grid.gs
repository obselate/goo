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

internal enum GridAutoRepeatMode { None; Fill; Fit }
internal enum GridAutoKind { Explicit; LockedMajor; LockedMinor; Auto }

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
    Unit == other.Unit && Value.Equals(other.Value) && Minimum.Equals(other.Minimum) && EqualityComparer[float64?].Default.Equals(Maximum, other.Maximum)

  /// Reports whether this track equals another object.
  public override func Equals(obj object?) bool -> if obj is GridTrack other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Unit), Value, Minimum, Maximum)

  internal func Validate(paramName string, minParam string? = nil, maxParam string? = nil, valueParam string? = nil) {
    let limit = float64(Single.MaxValue)
    if !Enum.IsDefined(Unit) { throw ArgumentOutOfRangeException(paramName) }
    if !Double.IsFinite(Minimum) || Minimum < 0.0 || Minimum > limit { throw ArgumentOutOfRangeException(minParam ?? paramName) }
    if let max = Maximum {
      if Double.IsNaN(max) || max < Minimum || (Double.IsFinite(max) && max > limit) { throw ArgumentOutOfRangeException(maxParam ?? paramName) }
    }
    if !Double.IsFinite(Value) || Value < 0.0 || (Unit != GridUnit.Fraction && Value > limit) || (Unit == GridUnit.Fraction && Value <= 0.0) {
      throw ArgumentOutOfRangeException(valueParam ?? paramName)
    }
  }

  shared {
    private func make(unit GridUnit, value float64, minimum float64, maximum float64?, param string) GridTrack {
      let track = GridTrack{ Unit: unit, Value: value, Minimum: minimum, Maximum: maximum }
      track.Validate(param, "minimum", "maximum", param)
      return track
    }

    /// Creates an Auto track fitting content within optional bounds.
    public func Auto(minimum float64 = 0.0, maximum float64? = nil) GridTrack -> make(GridUnit.Auto, 0.0, minimum, maximum, "minimum")
    /// Creates a Fixed-size track in layout units.
    public func Fixed(size float64) GridTrack -> make(GridUnit.Fixed, size, 0.0, nil, "size")
    /// Creates a fractional track that shares remaining space proportionally by weight.
    public func Fr(weight float64 = 1.0, minimum float64 = 0.0, maximum float64? = nil) GridTrack -> make(GridUnit.Fraction, weight, minimum, maximum, "weight")
    /// Creates a MinContent track sizing to items' minimum intrinsic size.
    public func MinContent(minimum float64 = 0.0, maximum float64? = nil) GridTrack -> make(GridUnit.MinContent, 0.0, minimum, maximum, "minimum")
    /// Creates a MaxContent track sizing to items' unconstrained content size.
    public func MaxContent(minimum float64 = 0.0, maximum float64? = nil) GridTrack -> make(GridUnit.MaxContent, 0.0, minimum, maximum, "minimum")

    /// Creates an array containing count copies of track.
    @OverloadResolutionPriority(2)
    public func Repeat(count int32, track GridTrack) []GridTrack {
      if count < 0 { throw ArgumentOutOfRangeException("count") }
      track.Validate("track")
      if count == 0 { return Array.Empty[GridTrack]() }
      let result = [count]GridTrack
      for i in 0 ... count { result[i] = track }
      return result
    }

    /// Creates an array repeating a track pattern count times.
    public func Repeat(count int32, tracks ...GridTrack) []GridTrack {
      if count < 0 { throw ArgumentOutOfRangeException("count") }
      if Object.ReferenceEquals(tracks, nil) || tracks.Length == 0 { return Array.Empty[GridTrack]() }
      return Repeat(count, tracks.AsSpan())
    }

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
      let result = [int32(total)]GridTrack
      for r in 0 ... count { tracks.CopyTo(result.AsSpan(r * tracks.Length, tracks.Length)) }
      return result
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
    column int32? = nil, row int32? = nil,
    columnSpan int32? = nil, rowSpan int32? = nil,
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
    EqualityComparer[int32?].Default.Equals(Column, other.Column) && EqualityComparer[int32?].Default.Equals(Row, other.Row)
      && EqualityComparer[int32?].Default.Equals(ColumnSpan, other.ColumnSpan) && EqualityComparer[int32?].Default.Equals(RowSpan, other.RowSpan)
      && EqualityComparer[LayoutAlign?].Default.Equals(HorizontalAlign, other.HorizontalAlign) && EqualityComparer[LayoutAlign?].Default.Equals(VerticalAlign, other.VerticalAlign)

  /// Reports whether this placement equals another object.
  public override func Equals(obj object?) bool -> if obj is GridPlacement other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Column, Row, ColumnSpan, RowSpan, HorizontalAlign, VerticalAlign)
}

/// Reports whether two grid placements are equal.
public func (left GridPlacement) operator == (right GridPlacement) bool -> left.Equals(right)

/// Reports whether two grid placements differ.
public func (left GridPlacement) operator != (right GridPlacement) bool -> !left.Equals(right)

internal struct GridTrackList {
  internal let Explicit ([]GridTrack)?
  internal let Auto GridTrack
  internal let RepeatCount int32
  internal let RepeatTrack GridTrack

  internal init(explicitTracks []GridTrack, autoTrack GridTrack, repeatCount int32 = 0, repeatTrack GridTrack = default(GridTrack)) {
    Explicit = explicitTracks
    Auto = autoTrack
    RepeatCount = repeatCount
    RepeatTrack = repeatTrack
  }

  internal prop ExplicitCount int32 {
    get {
      if RepeatCount > 0 { return RepeatCount }
      guard let exp = Explicit else { return 0 }
      return exp.Length
    }
  }
  internal func At(index int32) GridTrack {
    if RepeatCount > 0 { return index < RepeatCount ? RepeatTrack : Auto }
    guard let exp = Explicit else { return Auto }
    return index < exp.Length ? exp[index] : Auto
  }
}

internal struct GridResolvedItem {
  internal var ChildIndex int32
  internal var Column int32
  internal var Row int32
  internal var ColumnSpan int32
  internal var RowSpan int32
  internal var HAlign LayoutAlign
  internal var VAlign LayoutAlign
  internal var Kind GridAutoKind
}

internal struct GridSolveCache {
  internal var Valid bool
  internal var Version int64
  internal var Frame uint64
  internal var Available LayoutSize
  internal var Desired LayoutSize
  internal var ColGap float64
  internal var RowGap float64
  internal var ItemCount int32
  internal var CollapseEmptyCols bool
}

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
  internal var Cache GridSolveCache

  internal func Ensure[T any](ref arr []T, count int32) []T {
    if arr.Length < count { arr = [Math.Max(count, arr.Length * 2)]T }
    return arr
  }

  internal func EnsureOccupied(cellCount int64, preserveWords int32) int32 {
    if cellCount < 0L || cellCount > MaxOccupancyCells {
      throw InvalidOperationException("Grid placement exceeded supported occupancy bounds.")
    }
    let needed = int32((cellCount + 63L) >> 6)
    if Occupied.Length < needed {
      let next = [Math.Max(needed, Math.Max(8, Occupied.Length * 2))]uint64
      if preserveWords > 0 { Array.Copy(Occupied, next, Math.Min(preserveWords, Occupied.Length)) }
      Occupied = next
    } else if needed > preserveWords {
      Array.Clear(Occupied, preserveWords, needed - preserveWords)
    }
    return needed
  }

  internal func IsOccupied(index int64) bool ->
    (Occupied[int32(index >> 6)] & (1uL << int32(index & 63L))) != 0uL

  internal func SetOccupied(index int64) {
    let w = int32(index >> 6)
    Occupied[w] = Occupied[w] | (1uL << int32(index & 63L))
  }

  internal func Fits(minorStride int32, majorCap int32, maj int32, min int32, majSpan int32, minSpan int32) bool {
    if min + minSpan > minorStride { return false }
    for r in maj ... Math.Min(majorCap, maj + majSpan) {
      let rowBase = int64(r) * int64(minorStride)
      for c in min ... min + minSpan { if IsOccupied(rowBase + int64(c)) { return false } }
    }
    return true
  }

  internal func MarkOccupied(minorStride int32, ref majorCap int32, ref usedWords int32, maj int32, min int32, majSpan int32, minSpan int32) {
    let neededMaj = Grid.CheckedEnd(maj, majSpan)
    if neededMaj > majorCap {
      majorCap = int32(Math.Min(Math.Max(int64(neededMaj), int64(majorCap) * 2L), MaxOccupancyCells))
      usedWords = EnsureOccupied(int64(majorCap) * int64(minorStride), usedWords)
    }
    for r in maj ... neededMaj {
      let rowBase = int64(r) * int64(minorStride)
      for c in min ... min + minSpan { SetOccupied(rowBase + int64(c)) }
    }
  }

  internal func RepackStride(oldStride int32, newStride int32, majorCap int32, ref usedWords int32) {
    usedWords = EnsureOccupied(int64(majorCap) * int64(newStride), usedWords)
    for ri in 0 ... majorCap {
      let r = majorCap - 1 - ri
      for ci in 0 ... oldStride {
        let c = oldStride - 1 - ci
        let oldBit = int64(r) * int64(oldStride) + int64(c)
        if !IsOccupied(oldBit) { continue }
        let w = int32(oldBit >> 6)
        Occupied[w] = Occupied[w] & ~(1uL << int32(oldBit & 63L))
        SetOccupied(int64(r) * int64(newStride) + int64(c))
      }
    }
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

    private func validateAlign(align LayoutAlign?, paramName string) {
      if let value = align {
        if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException(paramName) }
      }
    }

    private func copyTracks(source IReadOnlyList[GridTrack]?, paramName string) []GridTrack {
      if source == nil || source.Count == 0 { return Array.Empty[GridTrack]() }
      let result = [source.Count]GridTrack
      for i in 0 ... source.Count {
        let track = source[i]
        track.Validate(paramName)
        result[i] = track
      }
      return result
    }

    private func copyTracksSpan(source ReadOnlySpan[GridTrack], paramName string) []GridTrack {
      if source.Length == 0 { return Array.Empty[GridTrack]() }
      let result = [source.Length]GridTrack
      for i in 0 ... source.Length {
        let track = source[i]
        track.Validate(paramName)
        result[i] = track
      }
      return result
    }

    private func createAutoRepeat(mode GridAutoRepeatMode, minColumnWidth float64, track GridTrack?) Grid {
      if !Double.IsFinite(minColumnWidth) || minColumnWidth <= 0.0 || minColumnWidth > float64(Single.MaxValue) {
        throw ArgumentOutOfRangeException("minColumnWidth")
      }
      let resolved = if let explicitTrack = track {
        explicitTrack.Validate("track")
        explicitTrack
      } else {
        GridTrack.Fr(1.0, minimum: minColumnWidth)
      }
      let g = Grid()
      g.autoRepeatMode = mode
      g.autoMinColumnWidth = minColumnWidth
      g.autoRepeatTrack = resolved
      return g
    }

    /// Creates a responsive Grid that auto-fills columns of at least minColumnWidth.
    public func AutoFill(minColumnWidth float64, track GridTrack? = nil) Grid ->
      createAutoRepeat(GridAutoRepeatMode.Fill, minColumnWidth, track)

    /// Creates a responsive Grid that auto-fits columns and collapses unused trailing tracks.
    public func AutoFit(minColumnWidth float64, track GridTrack? = nil) Grid ->
      createAutoRepeat(GridAutoRepeatMode.Fit, minColumnWidth, track)

    /// Merges explicit coordinates, spans, or alignment onto a child blob and returns it.
    public func Place[TBlob Blob](
      child TBlob, column int32? = nil, row int32? = nil,
      columnSpan int32? = nil, rowSpan int32? = nil,
      horizontal LayoutAlign? = nil, vertical LayoutAlign? = nil
    ) TBlob {
      if child == nil { throw ArgumentNullException("child") }
      if let c = column { if c < 0 { throw ArgumentOutOfRangeException("column") } }
      if let r = row { if r < 0 { throw ArgumentOutOfRangeException("row") } }
      if let cs = columnSpan { if cs < 1 { throw ArgumentOutOfRangeException("columnSpan") } }
      if let rs = rowSpan { if rs < 1 { throw ArgumentOutOfRangeException("rowSpan") } }
      validateAlign(horizontal, "horizontal")
      validateAlign(vertical, "vertical")
      let merged = if Placement.Has(child) {
        let existing = Placement.Get(child)
        GridPlacement{
          Column: column ?? existing.Column,
          Row: row ?? existing.Row,
          ColumnSpan: columnSpan ?? existing.ColumnSpan,
          RowSpan: rowSpan ?? existing.RowSpan,
          HorizontalAlign: horizontal ?? existing.HorizontalAlign,
          VerticalAlign: vertical ?? existing.VerticalAlign
        }
      } else {
        GridPlacement{
          Column: column, Row: row, ColumnSpan: columnSpan, RowSpan: rowSpan,
          HorizontalAlign: horizontal, VerticalAlign: vertical
        }
      }
      return Placement.Set(child, merged)
    }

    /// Merges column and row spans onto a child blob while preserving existing placement and returns it.
    public func Span[TBlob Blob](child TBlob, columns int32 = 1, rows int32 = 1) TBlob ->
      Place(child, columnSpan: columns, rowSpan: rows)

    /// Updates cell alignment on a child blob while preserving existing placement coordinates and spans.
    public func Align[TBlob Blob](child TBlob, horizontal LayoutAlign? = nil, vertical LayoutAlign? = nil) TBlob ->
      Place(child, horizontal: horizontal, vertical: vertical)
  }

  private var columns []GridTrack = Array.Empty[GridTrack]()
  private var rows []GridTrack = Array.Empty[GridTrack]()
  private var columnsView IReadOnlyList[GridTrack] = Array.AsReadOnly(Array.Empty[GridTrack]())
  private var rowsView IReadOnlyList[GridTrack] = Array.AsReadOnly(Array.Empty[GridTrack]())
  private var autoColumns GridTrack = GridTrack.Auto()
  private var autoRows GridTrack = GridTrack.Auto()
  private var flow GridFlow = GridFlow.Row
  private var dense bool
  private var horizontalAlign LayoutAlign = LayoutAlign.Stretch
  private var verticalAlign LayoutAlign = LayoutAlign.Stretch
  private var autoRepeatMode GridAutoRepeatMode = GridAutoRepeatMode.None
  private var autoMinColumnWidth float64
  private var autoRepeatTrack GridTrack

  /// Gets or sets the explicit column track definitions.
  public prop Columns IReadOnlyList[GridTrack] {
    get -> columnsView
    init { columns = copyTracks(value, "Columns")
      columnsView = Array.AsReadOnly(columns) }
  }
  /// Gets or sets the explicit row track definitions.
  public prop Rows IReadOnlyList[GridTrack] {
    get -> rowsView
    init { rows = copyTracks(value, "Rows")
      rowsView = Array.AsReadOnly(rows) }
  }
  /// Gets or sets the sizing rule for implicit columns. Defaults to Auto.
  public prop AutoColumns GridTrack {
    get -> autoColumns
    init { value.Validate("AutoColumns")
      autoColumns = value }
  }
  /// Gets or sets the sizing rule for implicit rows. Defaults to Auto.
  public prop AutoRows GridTrack {
    get -> autoRows
    init { value.Validate("AutoRows")
      autoRows = value }
  }
  /// Gets or sets the auto-placement direction. Defaults to Row.
  public prop Flow GridFlow {
    get -> flow
    init { if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("Flow") }
      flow = value }
  }
  /// Gets or sets whether auto-placement backfills earlier holes. Defaults to false.
  public prop Dense bool { get -> dense
    init -> dense = value }
  /// Gets or sets the default horizontal cell alignment. Defaults to Stretch.
  public prop HorizontalAlign LayoutAlign {
    get -> horizontalAlign
    init { validateAlign(value, "HorizontalAlign")
      horizontalAlign = value }
  }
  /// Gets or sets the default vertical cell alignment. Defaults to Stretch.
  public prop VerticalAlign LayoutAlign {
    get -> verticalAlign
    init { validateAlign(value, "VerticalAlign")
      verticalAlign = value }
  }

  /// Initializes a Grid layout with default settings.
  public init() { }

  /// Initializes a Grid layout with explicit column tracks.
  public init(columns ...GridTrack) {
    this.columns = copyTracks(columns, "columns")
    columnsView = Array.AsReadOnly(this.columns)
  }

  /// Initializes a Grid layout with explicit column tracks from a span.
  /// @param columns The explicit column track definitions.
  public init(@ParamCollection columns ReadOnlySpan[GridTrack]) {
    this.columns = copyTracksSpan(columns, "columns")
    columnsView = Array.AsReadOnly(this.columns)
  }

  /// Initializes a Grid layout with explicit column and optional row tracks.
  public init(columns IReadOnlyList[GridTrack], rows IReadOnlyList[GridTrack]? = nil) {
    this.columns = copyTracks(columns, "columns")
    columnsView = Array.AsReadOnly(this.columns)
    this.rows = copyTracks(rows, "rows")
    rowsView = Array.AsReadOnly(this.rows)
  }

  private func buildTrackList(isCol bool, availableWidth float64, colGap float64) GridTrackList {
    if !isCol { return GridTrackList(rows, autoRows) }
    if autoRepeatMode != GridAutoRepeatMode.None {
      let repeatCount = Double.IsFinite(availableWidth)
        ? Math.Max(1, int32(Math.Floor((availableWidth + colGap) / (autoMinColumnWidth + colGap))))
        : 1
      return GridTrackList(columns, autoColumns, repeatCount, autoRepeatTrack)
    }
    return GridTrackList(columns, autoColumns)
  }

  private func getScratch(context LayoutContext) GridScratch {
    let state = context.State
    if let existing = state.RetainedAlgorithmScratch as GridScratch { return existing }
    let created = GridScratch()
    state.RetainedAlgorithmScratch = created
    return created
  }

  private func placeItems(
    context LayoutContext, scratch GridScratch, explicitCols int32, explicitRows int32,
    out itemCount int32, out colCount int32, out rowCount int32
  ) {
    let childCount = context.ChildCount
    scratch.Ensure(ref scratch.Items, childCount)
    scratch.Ensure(ref scratch.Order, childCount)
    itemCount = 0
    let rowFlow = flow == GridFlow.Row
    var minorStride = Math.Max(1, rowFlow ? explicitCols : explicitRows)
    var maxMajor = rowFlow ? explicitRows : explicitCols

    for i in 0 ... childCount {
      if context.ChildDisplay(i) == Display.None { continue }
      let p = context.GetChildTrait(i, Placement)
      let cSpan = p.ColumnSpan ?? 1
      let rSpan = p.RowSpan ?? 1
      if cSpan < 1 || rSpan < 1 { throw ArgumentOutOfRangeException("GridPlacement") }
      if let c = p.Column { if c < 0 { throw ArgumentOutOfRangeException("GridPlacement.Column") } }
      if let r = p.Row { if r < 0 { throw ArgumentOutOfRangeException("GridPlacement.Row") } }
      let h = p.HorizontalAlign ?? horizontalAlign
      let v = p.VerticalAlign ?? verticalAlign
      if !Enum.IsDefined(h) || !Enum.IsDefined(v) { throw ArgumentOutOfRangeException("GridPlacement") }

      let majOpt = rowFlow ? p.Row : p.Column
      let minOpt = rowFlow ? p.Column : p.Row
      let majSpan = rowFlow ? rSpan : cSpan
      let minSpan = rowFlow ? cSpan : rSpan
      let maj = majOpt ?? 0
      let min = minOpt ?? 0
      minorStride = Math.Max(minorStride, minOpt != nil ? CheckedEnd(min, minSpan) : minSpan)
      if majOpt != nil { maxMajor = Math.Max(maxMajor, CheckedEnd(maj, majSpan)) }

      let kind = majOpt != nil && minOpt != nil ? GridAutoKind.Explicit
        : majOpt != nil ? GridAutoKind.LockedMajor
        : minOpt != nil ? GridAutoKind.LockedMinor : GridAutoKind.Auto
      scratch.Items[itemCount] = GridResolvedItem{
        ChildIndex: i, Column: min, Row: maj, ColumnSpan: minSpan, RowSpan: majSpan,
        HAlign: h, VAlign: v, Kind: kind
      }
      itemCount++
    }
    if itemCount == 0 {
      colCount = explicitCols
      rowCount = explicitRows
      return
    }
    var majorCap = Math.Max(1, maxMajor)
    var usedWords = scratch.EnsureOccupied(int64(majorCap) * int64(minorStride), 0)
    for idx in 0 ... itemCount {
      let item = scratch.Items[idx]
      if item.Kind == GridAutoKind.Explicit {
        scratch.MarkOccupied(minorStride, ref majorCap, ref usedWords, item.Row, item.Column, item.RowSpan, item.ColumnSpan)
      }
    }
    for idx in 0 ... itemCount {
      var item = scratch.Items[idx]
      if item.Kind != GridAutoKind.LockedMajor { continue }
      var min = 0
      while min + item.ColumnSpan <= minorStride && !scratch.Fits(minorStride, majorCap, item.Row, min, item.RowSpan, item.ColumnSpan) { min++ }
      let neededStride = CheckedEnd(min, item.ColumnSpan)
      if neededStride > minorStride {
        scratch.RepackStride(minorStride, neededStride, majorCap, ref usedWords)
        minorStride = neededStride
      }
      scratch.MarkOccupied(minorStride, ref majorCap, ref usedWords, item.Row, min, item.RowSpan, item.ColumnSpan)
      item.Column = min
      scratch.Items[idx] = item
    }
    var cursorMaj = 0
    var cursorMin = 0
    for idx in 0 ... itemCount {
      var item = scratch.Items[idx]
      if item.Kind != GridAutoKind.LockedMinor && item.Kind != GridAutoKind.Auto { continue }
      var maj = dense ? 0 : cursorMaj
      var min = item.Kind == GridAutoKind.LockedMinor ? item.Column : (dense ? 0 : cursorMin)
      if item.Kind == GridAutoKind.LockedMinor {
        if !dense && min < cursorMin { maj++ }
        while !scratch.Fits(minorStride, majorCap, maj, min, item.RowSpan, item.ColumnSpan) { maj++ }
      } else {
        while !scratch.Fits(minorStride, majorCap, maj, min, item.RowSpan, item.ColumnSpan) {
          min++
          if min + item.ColumnSpan > minorStride {
            maj++
            min = 0
          }
        }
      }
      scratch.MarkOccupied(minorStride, ref majorCap, ref usedWords, maj, min, item.RowSpan, item.ColumnSpan)
      item.Row = maj
      item.Column = min
      if !dense {
        cursorMaj = maj
        cursorMin = min + item.ColumnSpan
        if cursorMin >= minorStride {
          cursorMaj++
          cursorMin = 0
        }
      }
      scratch.Items[idx] = item
    }
    var actualMaxMaj = maxMajor
    for idx in 0 ... itemCount {
      var item = scratch.Items[idx]
      actualMaxMaj = Math.Max(actualMaxMaj, item.Row + item.RowSpan)
      if !rowFlow {
        let tmpCoord = item.Column
        item.Column = item.Row
        item.Row = tmpCoord
        let tmpSpan = item.ColumnSpan
        item.ColumnSpan = item.RowSpan
        item.RowSpan = tmpSpan
        scratch.Items[idx] = item
      }
    }
    colCount = rowFlow ? minorStride : Math.Max(1, actualMaxMaj)
    rowCount = rowFlow ? Math.Max(1, actualMaxMaj) : minorStride
  }

  private func sortOrder(scratch GridScratch, itemCount int32, isCol bool) {
    var hasMultiSpan = false
    for i in 0 ... itemCount {
      scratch.Order[i] = i
      if (isCol ? scratch.Items[i].ColumnSpan : scratch.Items[i].RowSpan) > 1 { hasMultiSpan = true }
    }
    if !hasMultiSpan { return }
    for i in 1 ... itemCount {
      let key = scratch.Order[i]
      let keySpan = isCol ? scratch.Items[key].ColumnSpan : scratch.Items[key].RowSpan
      var j = i - 1
      while j >= 0 {
        let cur = scratch.Order[j]
        if (isCol ? scratch.Items[cur].ColumnSpan : scratch.Items[cur].RowSpan) <= keySpan { break }
        scratch.Order[j + 1] = cur
        j--
      }
      scratch.Order[j + 1] = key
    }
  }

  private func isGrowEligible(track GridTrack, currentSize float64, intrinsicFractions bool) bool ->
    currentSize < (track.Maximum ?? Double.PositiveInfinity)
      && (track.Unit == GridUnit.Auto || track.Unit == GridUnit.MinContent || track.Unit == GridUnit.MaxContent
        || (intrinsicFractions && track.Unit == GridUnit.Fraction))

  private func hasUnit(in tracks GridTrackList, start int32, count int32, unit GridUnit) bool {
    for i in start ... start + count { if tracks.At(i).Unit == unit { return true } }
    return false
  }
  private func hasFraction(in tracks GridTrackList, start int32, count int32) bool -> hasUnit(in tracks, start, count, GridUnit.Fraction)

  private func allEligibleMinContent(in tracks GridTrackList, sizes []float64, start int32, count int32) bool {
    var anyMin = false
    for i in start ... start + count {
      let track = tracks.At(i)
      if track.Unit == GridUnit.MinContent { anyMin = true }
      else if isGrowEligible(track, sizes[i], true) { return false }
    }
    return anyMin
  }

  private func matchesFillMode(t GridTrack, size float64, mode int32, intrinsicFractions bool) bool -> switch mode {
    case 0: t.Unit == GridUnit.MinContent
    case 1: isGrowEligible(t, size, intrinsicFractions)
    case 2: t.Unit == GridUnit.Auto
    case _: t.Unit == GridUnit.Fraction
  }

  private func waterFill(
    in tracks GridTrackList, target []float64, caps ([]float64)?,
    start int32, count int32, ref remaining float64,
    mode int32, intrinsicFractions bool, activeFlags ([]bool)?
  ) {
    let end = start + count
    let isFrac = mode == 3
    for _ in 0 ... count {
      if remaining <= Epsilon { break }
      var maxWeight = isFrac ? 0.0 : 1.0
      if isFrac {
        for i in start ... end {
          if activeFlags != nil && !activeFlags[i] { continue }
          let t = tracks.At(i)
          if t.Unit == GridUnit.Fraction && target[i] < (t.Maximum ?? Double.PositiveInfinity) { maxWeight = Math.Max(maxWeight, t.Value) }
        }
        if maxWeight <= 0.0 { break }
      }
      var totalWeight = 0.0
      for i in start ... end {
        if activeFlags != nil && !activeFlags[i] { continue }
        let t = tracks.At(i)
        if target[i] < (caps != nil ? caps[i] : (t.Maximum ?? Double.PositiveInfinity)) && matchesFillMode(t, target[i], mode, intrinsicFractions) {
          totalWeight += isFrac ? (t.Value / maxWeight) : 1.0
        }
      }
      if totalWeight <= 0.0 { break }
      var added = 0.0
      for i in start ... end {
        if activeFlags != nil && !activeFlags[i] { continue }
        let t = tracks.At(i)
        let cap = caps != nil ? caps[i] : (t.Maximum ?? Double.PositiveInfinity)
        if target[i] >= cap || !matchesFillMode(t, target[i], mode, intrinsicFractions) { continue }
        let delta = Math.Min(remaining * (isFrac ? (t.Value / maxWeight) : 1.0) / totalWeight, cap - target[i])
        target[i] += delta
        added += delta
      }
      if added <= 0.0 { break }
      remaining -= added
    }
  }

  private func growSpan(in tracks GridTrackList, sizes []float64, start int32, count int32, desired float64, gap float64, intrinsicFractions bool) {
    if count == 1 {
      let track = tracks.At(start)
      if isGrowEligible(track, sizes[start], intrinsicFractions) && desired > sizes[start] {
        sizes[start] = Math.Min(desired, track.Maximum ?? Double.PositiveInfinity)
      }
      return
    }
    var remaining = desired - spanSize(sizes, start, count, gap)
    if remaining <= Epsilon { return }
    waterFill(in tracks, sizes, nil, start, count, ref remaining, 0, intrinsicFractions, nil)
    if remaining > Epsilon { waterFill(in tracks, sizes, nil, start, count, ref remaining, 1, intrinsicFractions, nil) }
  }

  private func resolveTracks(
    isCol bool, context LayoutContext, scratch GridScratch, in tracks GridTrackList,
    itemCount int32, trackCount int32, available float64, gap float64, colGap float64, collapseEmptyCols bool
  ) float64 {
    if trackCount <= 0 { return 0.0 }
    let sizes = isCol ? scratch.Ensure(ref scratch.ColSizes, trackCount) : scratch.Ensure(ref scratch.RowSizes, trackCount)
    let offsets = isCol ? scratch.Ensure(ref scratch.ColOffsets, trackCount) : scratch.Ensure(ref scratch.RowOffsets, trackCount)
    var activeFlags ([]bool)? = nil
    if isCol && collapseEmptyCols {
      let flags = scratch.Ensure(ref scratch.ColActive, trackCount)
      Array.Clear(flags, 0, trackCount)
      for idx in 0 ... itemCount {
        let item = scratch.Items[idx]
        for c in item.Column ... item.Column + item.ColumnSpan { flags[c] = true }
      }
      for c in tracks.RepeatCount ... trackCount { flags[c] = true }
      activeFlags = flags
    }

    for i in 0 ... trackCount {
      if activeFlags != nil && !activeFlags[i] {
        sizes[i] = 0.0
        continue
      }
      let track = tracks.At(i)
      sizes[i] = track.Unit == GridUnit.Fixed
        ? Math.Clamp(track.Value, track.Minimum, track.Maximum ?? Double.PositiveInfinity)
        : track.Minimum
    }

    let finite = Double.IsFinite(available)
    if itemCount > 0 {
      sortOrder(scratch, itemCount, isCol)
      for oi in 0 ... itemCount {
        let item = scratch.Items[scratch.Order[oi]]
        let start = isCol ? item.Column : item.Row
        let span = isCol ? item.ColumnSpan : item.RowSpan
        if finite && hasFraction(in tracks, start, span) { continue }
        let axisConstraint = allEligibleMinContent(in tracks, sizes, start, span)
          ? LayoutConstraint.MinContent : LayoutConstraint.Unbounded
        let measured = if isCol {
          context.MeasureChild(item.ChildIndex, axisConstraint, LayoutConstraint.Unbounded)
        } else {
          let cellW = spanExtent(scratch.ColSizes, scratch.ColOffsets, item.Column, item.ColumnSpan, colGap, collapseEmptyCols)
          let wConstraint = item.HAlign == LayoutAlign.Stretch ? LayoutConstraint.Exactly(cellW) : LayoutConstraint.AtMost(cellW)
          context.MeasureChild(item.ChildIndex, wConstraint, axisConstraint)
        }
        growSpan(in tracks, sizes, start, span, isCol ? measured.Width : measured.Height, gap, !finite)
      }
      if isCol && finite {
        shrinkAutoColumns(context, scratch, in tracks, sizes, itemCount, trackCount, available, gap, activeFlags)
      }
    }

    if finite {
      var remaining = available - computeExtent(sizes, trackCount, gap, activeFlags, nil)
      waterFill(in tracks, sizes, nil, 0, trackCount, ref remaining, 3, false, activeFlags)
    } else {
      scaleIntrinsicFractions(in tracks, sizes, trackCount, activeFlags)
    }
    return computeExtent(sizes, trackCount, gap, activeFlags, offsets)
  }

  private func shrinkAutoColumns(
    context LayoutContext, scratch GridScratch, in tracks GridTrackList, sizes []float64,
    itemCount int32, colCount int32, availableWidth float64, colGap float64, activeFlags ([]bool)?
  ) {
    let overflow = computeExtent(sizes, colCount, colGap, activeFlags, nil) - availableWidth
    if overflow <= Epsilon { return }
    let minSizes = scratch.Ensure(ref scratch.MinSizes, colCount)
    var anyAuto = false
    for i in 0 ... colCount {
      let track = tracks.At(i)
      let isAuto = track.Unit == GridUnit.Auto && (activeFlags == nil || activeFlags[i])
      if isAuto { anyAuto = true }
      minSizes[i] = isAuto ? track.Minimum : sizes[i]
    }
    if !anyAuto { return }

    for oi in 0 ... itemCount {
      let item = scratch.Items[scratch.Order[oi]]
      if hasFraction(in tracks, item.Column, item.ColumnSpan) || !hasUnit(in tracks, item.Column, item.ColumnSpan, GridUnit.Auto) { continue }
      let minW = context.MeasureChild(item.ChildIndex, LayoutConstraint.MinContent, LayoutConstraint.Unbounded).Width
      if item.ColumnSpan == 1 {
        let c = item.Column
        if minW > minSizes[c] { minSizes[c] = Math.Min(minW, sizes[c]) }
      } else {
        var deficit = minW - spanSize(minSizes, item.Column, item.ColumnSpan, colGap)
        waterFill(in tracks, minSizes, sizes, item.Column, item.ColumnSpan, ref deficit, 2, false, nil)
      }
    }

    var totalSlack = 0.0
    for i in 0 ... colCount {
      if sizes[i] > minSizes[i] { totalSlack += sizes[i] - minSizes[i] }
    }
    if totalSlack <= Epsilon { return }
    let ratio = Math.Min(1.0, overflow / totalSlack)
    for i in 0 ... colCount {
      if sizes[i] > minSizes[i] { sizes[i] -= (sizes[i] - minSizes[i]) * ratio }
    }
  }

  private func scaleIntrinsicFractions(in tracks GridTrackList, sizes []float64, trackCount int32, activeFlags ([]bool)?) {
    var flexFactor = 0.0
    for i in 0 ... trackCount {
      if activeFlags != nil && !activeFlags[i] { continue }
      let t = tracks.At(i)
      if t.Unit == GridUnit.Fraction && t.Value > 0.0 { flexFactor = Math.Max(flexFactor, sizes[i] / t.Value) }
    }
    if flexFactor <= 0.0 { return }
    for i in 0 ... trackCount {
      if activeFlags != nil && !activeFlags[i] { continue }
      let t = tracks.At(i)
      if t.Unit == GridUnit.Fraction {
        sizes[i] = Math.Clamp(Math.Max(sizes[i], flexFactor * t.Value), t.Minimum, t.Maximum ?? Double.PositiveInfinity)
      }
    }
  }

  private func spanSize(sizes []float64, start int32, count int32, gap float64) float64 {
    var total = count > 1 ? float64(count - 1) * gap : 0.0
    for i in start ... start + count { total += sizes[i] }
    return total
  }

  private func computeExtent(sizes []float64, count int32, gap float64, activeFlags ([]bool)?, offsets ([]float64)?) float64 {
    var cursor = 0.0
    var seenActive = false
    for i in 0 ... count {
      if activeFlags != nil && !activeFlags[i] {
        if offsets != nil { offsets[i] = cursor }
        continue
      }
      if seenActive { cursor += gap }
      if offsets != nil { offsets[i] = cursor }
      cursor += sizes[i]
      seenActive = true
    }
    return cursor
  }

  private func spanExtent(sizes []float64, offsets []float64, start int32, count int32, gap float64, useOffsets bool) float64 ->
    count <= 0 ? 0.0 : count == 1 ? sizes[start]
      : useOffsets ? (offsets[start + count - 1] - offsets[start]) + sizes[start + count - 1]
      : spanSize(sizes, start, count, gap)

  private func solveLayout(context LayoutContext, scratch GridScratch, available LayoutSize, saveCache bool) GridSolveCache {
    let colGap = context.ColumnGap
    let rowGap = context.RowGap
    let colTracks = buildTrackList(true, available.Width, colGap)
    let rowTracks = buildTrackList(false, available.Height, rowGap)
    let collapseEmptyCols = autoRepeatMode == GridAutoRepeatMode.Fit

    placeItems(context, scratch, colTracks.ExplicitCount, rowTracks.ExplicitCount, out var itemCount, out var colCount, out var rowCount)
    let totalW = resolveTracks(true, context, scratch, in colTracks, itemCount, colCount, available.Width, colGap, colGap, collapseEmptyCols)
    let totalH = resolveTracks(false, context, scratch, in rowTracks, itemCount, rowCount, available.Height, rowGap, colGap, collapseEmptyCols)

    let solved = GridSolveCache{
      Valid: saveCache && Double.IsFinite(available.Width) && Double.IsFinite(available.Height),
      Version: context.State.Version, Frame: context.State.ActiveFrame,
      Available: available, Desired: LayoutSize(totalW, totalH), ColGap: colGap, RowGap: rowGap,
      ItemCount: itemCount, CollapseEmptyCols: collapseEmptyCols
    }
    if saveCache { scratch.Cache = solved }
    return solved
  }

  func (LayoutAlgorithm) Measure(context LayoutContext, available LayoutSize) LayoutSize {
    let hasExplicit = columns.Length > 0 || rows.Length > 0 || autoRepeatMode == GridAutoRepeatMode.Fill
    if context.ChildCount == 0 && !hasExplicit { return LayoutSize{} }
    return solveLayout(context, context.Scratch[GridScratch](), available, true).Desired
  }

  func (LayoutAlgorithm) Arrange(context LayoutContext, finalSize LayoutSize) {
    let childCount = context.ChildCount
    if childCount == 0 { return }
    let scratch = context.Scratch[GridScratch]()
    let colGap = context.ColumnGap
    let rowGap = context.RowGap
    let state = context.State
    var solved = scratch.Cache
    if !(solved.Valid && solved.Version == context.Version && solved.Frame == state.ActiveFrame
      && solved.Available.Width == finalSize.Width && solved.Available.Height == finalSize.Height
      && solved.ColGap == colGap && solved.RowGap == rowGap) {
      solved = solveLayout(context, scratch, finalSize, false)
    }
    if solved.ItemCount == 0 { return }

    let rtl = context.Direction == Direction.RightToLeft
    let mirrorWidth = rtl ? Math.Max(finalSize.Width, solved.Desired.Width) : 0.0
    var itemCursor = 0
    for i in 0 ... childCount {
      if itemCursor >= solved.ItemCount || scratch.Items[itemCursor].ChildIndex != i {
        continue
      }
      let item = scratch.Items[itemCursor]
      itemCursor++
      let cellW = spanExtent(scratch.ColSizes, scratch.ColOffsets, item.Column, item.ColumnSpan, colGap, solved.CollapseEmptyCols)
      let cellH = spanExtent(scratch.RowSizes, scratch.RowOffsets, item.Row, item.RowSpan, rowGap, false)
      let rawX = scratch.ColOffsets[item.Column]
      Overlay.ArrangeAligned(context, i, rtl ? mirrorWidth - rawX - cellW : rawX, scratch.RowOffsets[item.Row], cellW, cellH, item.HAlign, item.VAlign, rtl)
    }
  }

  /// Determines whether this Grid has the same configuration as another Grid.
  public func Equals(other Grid?) bool ->
    other != nil && flow == other.flow && dense == other.dense
      && horizontalAlign == other.horizontalAlign && verticalAlign == other.verticalAlign
      && autoColumns.Equals(other.autoColumns) && autoRows.Equals(other.autoRows)
      && autoRepeatMode == other.autoRepeatMode && autoMinColumnWidth == other.autoMinColumnWidth
      && autoRepeatTrack.Equals(other.autoRepeatTrack)
      && ReadOnlySpan[GridTrack](columns).SequenceEqual(other.columns)
      && ReadOnlySpan[GridTrack](rows).SequenceEqual(other.rows)

  /// Determines whether this Grid equals another object.
  public override func Equals(obj object?) bool -> Equals(obj as Grid?)

  /// Computes a hash code from the Grid configuration.
  public override func GetHashCode() int32 {
    var hash = HashCode()
    hash.Add(HashCode.Combine(flow, dense, horizontalAlign, verticalAlign, autoColumns, autoRows, autoRepeatMode, autoMinColumnWidth))
    hash.Add(autoRepeatTrack)
    for i in 0 ... columns.Length { hash.Add(columns[i]) }
    for i in 0 ... rows.Length { hash.Add(rows[i]) }
    return hash.ToHashCode()
  }
}

/// Checks whether two Grid configurations are equal.
public func (left Grid?) operator == (right Grid?) bool ->
  Object.ReferenceEquals(left, right) || (left != nil && left.Equals(right))

/// Checks whether two Grid configurations differ.
public func (left Grid?) operator != (right Grid?) bool -> !(left == right)
