package Goo

import System

// Describes a cell mount. The retained Cell instance lives on the fiber Node.
internal open class CellElement : Blob {
  internal init() : base(BlobKind.Cell) { }

  internal override func coreBlob() { }

  internal prop CellType Type { get; init; }
  internal override prop DeclaredCellType Type { get -> CellType }
  internal prop Factory Func[Cell]? { get; init; }

  internal open override func CreateCell() Cell {
    guard let factory = Factory else {
      throw InvalidOperationException("Cell mount has no factory")
    }
    return factory()
  }

  internal open override func ApplyCellInput(cell Cell) { }

  internal override func MatchesCell(old Cell) bool ->
    !old.disposed && old.mountKey == Key
      && (old.GetType() == CellType || (CellType.IsAssignableFrom(old.GetType()) && Key != nil))
}

internal sealed class CellInputElement[TProps any] : CellElement {
  internal prop Props TProps { get; init; }

  internal override func ApplyCellInput(cell Cell) {
    if cell is Cell[TProps] {
      cell.propsOwner = CallbackOwner
      cell.SetProps(Props)
    }
  }
}

internal sealed class ScopeCell : Cell {
  internal var Builder Func[Blob]

  internal init(builder Func[Blob]) { Builder = builder }

  protected override func Build() Blob {
    let result = Builder()
    if result == nil { throw InvalidOperationException("Cell.Scope builder returned nil.") }
    return result
  }
}

internal sealed class CellScopeElement : CellElement {
  internal prop Builder Func[Blob] { get; init; }

  internal override func CreateCell() Cell -> ScopeCell(Builder)

  internal override func ApplyCellInput(cell Cell) {
    if cell is ScopeCell {
      cell.Builder = Builder
      cell.MarkDirtyFromInput()
    }
  }
}

internal sealed class FuncCell[TValue any] : Cell[TValue] {
  internal var Builder Func[TValue, Blob]

  internal init(builder Func[TValue, Blob]) { Builder = builder }

  protected override func Build() Blob {
    let result = Builder(Props)
    if result == nil { throw InvalidOperationException("Cell.Scope builder returned nil.") }
    return result
  }
}

internal sealed class CellFuncElement[TValue any] : CellElement {
  internal prop Value TValue { get; init; }
  internal prop Builder Func[TValue, Blob] { get; init; }

  internal override func CreateCell() Cell -> FuncCell[TValue](Builder)

  internal override func ApplyCellInput(cell Cell) {
    if cell is FuncCell[TValue] {
      cell.Builder = Builder
      cell.propsOwner = CallbackOwner
      cell.SetProps(Value)
    }
  }
}
