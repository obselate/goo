package Goo

import System

internal sealed class StatelessComponentCell : Cell {
  internal let ComponentType Type
  private var current Component?

  internal init(component Component) {
    ComponentType = component.GetType()
  }

  internal func Apply(next Component) {
    if let previous = current {
      let reader = Cell.StateReader
      Cell.StateReader = nil
      var changed = true
      try {
        changed = next.CheckShouldRebuild(previous)
      } finally {
        Cell.StateReader = reader
      }
      current = next
      if changed { MarkDirtyFromInput() }
    } else {
      current = next
      MarkDirtyFromInput()
    }
  }

  protected override func Build() Blob {
    guard let component = current else {
      throw InvalidOperationException("Stateless component has no declaration.")
    }
    var env = ContextEnvironment.Current
    env.CallbackCell = component.CallbackOwner
    let previous = ContextEnvironment.Enter(env)
    try {
      let result = component.BuildOutput()
      if result == nil {
        throw InvalidOperationException("${component.GetType().Name}.Build returned nil.")
      }
      return result
    } finally {
      ContextEnvironment.Current = previous
    }
  }
}

/// Defines a stateless declarative UI component that drops directly into Children.
/// Subclasses can override Equals or ShouldRebuild to skip unchanged subtree rebuilds.
public abstract class Component : Blob {
  /// Initializes a stateless component declaration.
  protected init() : base(BlobKind.Cell) { }

  internal override func coreBlob() { }

  /// Builds the component's declarative UI subtree.
  protected open func Build() Blob;

  internal func BuildOutput() Blob -> Build()

  /// Determines whether an updated component instance requires rebuilding its subtree.
  /// Defaults to inequality via Equals(previous).
  protected open func ShouldRebuild(previous Component) bool -> !Equals(previous)

  internal func CheckShouldRebuild(previous Component) bool -> ShouldRebuild(previous)

  internal override prop DeclaredCellType Type { get -> GetType() }

  internal override func CreateCell() Cell -> StatelessComponentCell(this)

  internal override func ApplyCellInput(cell Cell) {
    if cell is StatelessComponentCell stateless {
      stateless.Apply(this)
    }
  }

  internal override func MatchesCell(old Cell) bool {
    if old.disposed || old.mountKey != Key { return false }
    return if old is StatelessComponentCell stateless { stateless.ComponentType == GetType() } else { false }
  }
}

/// Defines a stateful component declaration paired with a retained Cell instance of type TCell.
/// When TCell derives from Cell[TProps], this component instance is delivered as TCell's Props.
/// @typeparam TCell retained stateful Cell type
public abstract class Component[TCell Cell init()] : Blob {
  /// Initializes a stateful component declaration.
  protected init() : base(BlobKind.Cell) { }

  internal override func coreBlob() { }

  internal override prop DeclaredCellType Type { get -> typeof(TCell) }

  internal override func CreateCell() Cell -> CellMountFactory[TCell].Instance()

  internal override func ApplyCellInput(cell Cell) {
    cell.ApplyComponentProps(this, CallbackOwner)
  }

  internal override func MatchesCell(old Cell) bool {
    return !old.disposed && old.mountKey == Key
      && (old.GetType() == typeof(TCell) || (typeof(TCell).IsAssignableFrom(old.GetType()) && Key != nil))
  }
}
