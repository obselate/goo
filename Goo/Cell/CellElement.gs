package Goo

import System

// Describes a cell mount. The retained Cell instance lives on the fiber Node.
internal open class CellElement : Blob {
  internal init() : base(BlobKind.Cell) { }
  internal override func coreBlob() { }
  internal prop CellType Type { get; init; }
  internal override prop DeclaredCellType Type { get -> CellType }
  internal prop Factory Func[Cell]? { get; init; }
  internal prop Apply ((Cell, Cell?) -> void)? { get; init; }

  internal open override func CreateCell() Cell ->
    (Factory ?? throw InvalidOperationException("Cell mount has no factory")).Invoke()

  internal open override func ApplyCellInput(cell Cell) { if let fn = Apply { fn(cell, CallbackOwner) } }

  internal override func MatchesCell(old Cell) bool ->
    !old.disposed && old.mountKey == Key
      && (old.GetType() == CellType || (CellType.IsAssignableFrom(old.GetType()) && Key != nil))
}

private func reqBlob(b Blob?) Blob -> b ?? throw InvalidOperationException("Cell.Scope builder returned nil.")

internal sealed class ScopeCell(builder Func[Blob]) : Cell {
  internal var Builder Func[Blob] = builder
  internal func SetBuilder(b Func[Blob]) {
    Builder = b
    MarkDirtyFromInput()
  }
  protected override func Build() Blob -> reqBlob(Builder())
}

internal sealed class FuncCell[TValue any](builder Func[TValue, Blob]) : Cell[TValue] {
  internal var Builder Func[TValue, Blob] = builder
  internal func SetInput(b Func[TValue, Blob], v TValue, owner Cell?) {
    Builder = b
    SetPropsInput(v, owner)
  }
  protected override func Build() Blob -> reqBlob(Builder(Props))
}
