package Goo

import System

// Describes a cell mount. The retained Cell instance lives on the fiber Node.
internal open class CellElement : Blob {
  internal init() : base(BlobKind.Cell) { }
  internal override func coreBlob() { }
  internal prop CellType Type { get; init; }
  internal override prop DeclaredCellType Type { get -> CellType }
  internal prop Factory Func[Cell]? { get; init; }
  internal prop Apply ((Cell) -> void)? { get; init; }

  internal open override func CreateCell() Cell {
    let cell = (Factory ?? throw InvalidOperationException("Cell mount has no factory")).Invoke()
    if Key == nil && cell != nil && cell.GetType() != CellType {
      let name = cell.GetType().Name
      throw InvalidOperationException("Cell.Mount factory for ${CellType.Name} created a $name: "
        + "give each class its own key, or mount $name by its own type.")
    }
    return cell
  }

  internal open override func ApplyCellInput(cell Cell) -> Apply?.Invoke(cell)

  internal override func MatchesCell(old Cell) bool ->
    !old.disposed && old.mountKey == Key && old.mountType == CellType
}

private func reqBlob(b Blob?) Blob -> b ?? throw InvalidOperationException(
  "The builder of Cell.Scope returned null: return an empty Container to show nothing.")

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
  internal func SetInput(b Func[TValue, Blob], v TValue) {
    Builder = b
    let _ = SetProps(v)
  }
  protected override func Build() Blob -> reqBlob(Builder(Props))
}
